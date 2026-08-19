# main.py
import asyncio
import hmac
import io
import json
import logging
import os
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any

import httpx
import jwt as pyjwt
from fastapi import FastAPI, Depends, HTTPException, Security, status, Request, UploadFile, File, Form
from pydantic import BaseModel, conint
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import APIKeyHeader, HTTPBearer, HTTPAuthorizationCredentials
from fastapi import Query
from sqlalchemy import select, desc, text
from sqlalchemy.ext.asyncio import AsyncSession
from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from starlette.responses import JSONResponse, StreamingResponse

from dotenv import load_dotenv
load_dotenv()

from db import engine, get_db, AsyncSessionLocal
from models import (
    Base, SubmissionDB, SubmissionStatus,
    TeacherPatchQuestion, TeacherRegradeQuestion
)
from pipeline.corrector import (
    interpretar_prova_fisica,
    preparar_correcao_manual,
    _fetch_current_gabaritos,
)
from pipeline.parecer_ia import (
    FUSAO_PROMPT_VERSION,
    fundir_pareceres,
    gerar_pareceres_aluno,
)

logger = logging.getLogger(__name__)

app = FastAPI(title="Avaliei AI - Correção", version="0.4.0")


@app.get("/health")
async def health_check():
    return {"status": "ok"}


# ── Rate Limiting ────────────────────────────────────────────────────────────
limiter = Limiter(key_func=get_remote_address)
app.state.limiter = limiter


@app.exception_handler(RateLimitExceeded)
async def _rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={"detail": "Muitas requisições. Tente novamente em alguns segundos."},
    )


# ── CORS ──────────────────────────────────────────────────────────────────────
# Em produção, defina ALLOWED_ORIGINS com o(s) domínio(s) exatos do frontend.
_default_origins = "http://localhost:8080,http://localhost:5173,http://127.0.0.1:8080,http://127.0.0.1:5173"
_allowed_origins = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", _default_origins).split(",")
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Autenticação (API Key OU JWT do Supabase) ────────────────────────────────
_api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
_bearer_scheme = HTTPBearer(auto_error=False)

API_SECRET_KEY = os.getenv("API_SECRET_KEY", "")
SUPABASE_JWT_SECRET = os.getenv("SUPABASE_JWT_SECRET", "")


@dataclass
class AuthInfo:
    """Resultado da autenticação. user_id é preenchido quando auth via JWT."""
    user_id: Optional[str] = None


async def verify_auth(
    api_key: Optional[str] = Security(_api_key_header),
    credentials: Optional[HTTPAuthorizationCredentials] = Security(_bearer_scheme),
) -> AuthInfo:
    """
    Autentica via API Key (server-to-server) ou JWT do Supabase (frontend).
    Usa hmac.compare_digest para evitar timing attacks na comparação de chaves.
    """
    # 1. API Key (server-to-server)
    if api_key and API_SECRET_KEY:
        if hmac.compare_digest(api_key, API_SECRET_KEY):
            return AuthInfo()

    # 2. Supabase JWT (frontend)
    if credentials and SUPABASE_JWT_SECRET:
        try:
            payload = pyjwt.decode(
                credentials.credentials,
                SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                audience="authenticated",
            )
            return AuthInfo(user_id=payload.get("sub"))
        except pyjwt.PyJWTError:
            pass

    # Dev mode: nenhuma chave configurada → acesso livre (com aviso)
    if not API_SECRET_KEY and not SUPABASE_JWT_SECRET:
        logger.warning(
            "Nenhuma autenticação configurada (API_SECRET_KEY / SUPABASE_JWT_SECRET). "
            "Configure pelo menos uma para produção."
        )
        return AuthInfo()

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Autenticação inválida. Envie X-API-Key ou Authorization: Bearer <token>.",
    )


# ── Helpers ──────────────────────────────────────────────────────────────────
def _now() -> datetime:
    return datetime.now(timezone.utc)


def _require_uuid(value: str, name: str) -> str:
    """Valida ids de path/body interpolados em URLs PostgREST: um id fora do
    formato UUID viraria 400 do PostgREST (→ 500 aqui) ou quebraria a query
    (`&`/`#` injetam parâmetros). Levanta 422 com mensagem clara."""
    try:
        return str(uuid.UUID(str(value)))
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=422, detail=f"{name} inválido (esperado UUID).")


# Background tasks tracking (evita garbage collection silenciosa)
_background_tasks: set = set()

# Shared httpx client for Supabase calls (connection pooling)
_http_client: Optional[httpx.AsyncClient] = None


def _get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(timeout=30)
    return _http_client


@app.on_event("startup")
async def startup():
    global _http_client
    _http_client = httpx.AsyncClient(timeout=30)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

        # Migration: adicionar colunas id_escola e id_professor se não existem
        for col in ("id_escola", "id_professor"):
            try:
                await conn.execute(text(
                    f"ALTER TABLE submissions ADD COLUMN {col} VARCHAR(64)"
                ))
                logger.info("Coluna '%s' adicionada à tabela submissions.", col)
            except Exception:
                pass  # coluna já existe

        # Backfill: popular colunas em rows antigos que não as têm
        rows = (await conn.execute(text(
            "SELECT submission_id, payload_json FROM submissions WHERE id_escola IS NULL"
        ))).fetchall()
        for row in rows:
            try:
                payload = json.loads(row[1])
                await conn.execute(
                    text(
                        "UPDATE submissions SET id_escola = :escola, id_professor = :prof "
                        "WHERE submission_id = :sid"
                    ),
                    {
                        "escola": payload.get("id_escola"),
                        "prof": payload.get("id_professor"),
                        "sid": row[0],
                    },
                )
            except Exception:
                pass
        if rows:
            logger.info("Backfill concluído para %d submissions.", len(rows))


@app.on_event("shutdown")
async def shutdown():
    global _http_client
    if _http_client and not _http_client.is_closed:
        await _http_client.aclose()


async def _get_submission_or_404(db: AsyncSession, submission_id: str) -> SubmissionDB:
    row = await db.get(SubmissionDB, submission_id)
    if not row:
        raise HTTPException(status_code=404, detail="submission_id não encontrado")
    return row


# ── Job de leitura (IA) com retry e backoff exponencial ─────────────────────
_MAX_RETRIES = 3
_RETRY_DELAYS = [1, 3, 6]  # segundos entre tentativas


async def _run_phys_job(submission_id: str) -> None:
    """Job de prova FÍSICA: LEITURA/interpretação por IA (transcreve/marca) →
    status `interpretada`, SEM nota. A nota não é mais dada por IA — depois da
    conferência, "Seguir para correção" materializa a correção MANUAL inline
    (`preparar_correcao_manual`) e o professor corrige questão a questão.
    Tenta até _MAX_RETRIES vezes com backoff exponencial."""
    last_error: Optional[Exception] = None

    for attempt in range(_MAX_RETRIES):
        async with AsyncSessionLocal() as db:
            row = await db.get(SubmissionDB, submission_id)
            if not row:
                return
            try:
                row.status = SubmissionStatus.INTERPRETANDO_IA.value
                row.updated_at = _now()
                await db.commit()

                payload = json.loads(row.payload_json)
                result = await interpretar_prova_fisica(payload)

                row.result_json = json.dumps(result, ensure_ascii=False)
                row.status = SubmissionStatus.INTERPRETADA.value
                row.updated_at = _now()
                await db.commit()
                return  # sucesso

            except Exception as e:
                last_error = e
                logger.warning(
                    "Falha na leitura da submission %s (tentativa %d/%d): %s",
                    submission_id, attempt + 1, _MAX_RETRIES, e,
                )

        if attempt < _MAX_RETRIES - 1:
            await asyncio.sleep(_RETRY_DELAYS[attempt])

    # Falhou todas as tentativas — preserva o result_json (a leitura, se houver).
    async with AsyncSessionLocal() as db:
        row = await db.get(SubmissionDB, submission_id)
        if row:
            row.status = SubmissionStatus.ERRO.value
            row.error_message = f"Leitura falhou após {_MAX_RETRIES} tentativas."
            row.updated_at = _now()
            await db.commit()
    logger.error("Submission %s falhou na leitura: %s", submission_id, last_error)


def _dispatch_bg(coro) -> None:
    """Agenda uma corrotina de job em background e mantém referência forte."""
    task = asyncio.create_task(coro)
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)


# ── Job do PARECER DA IA (análise da resolução do aluno) ────────────────────
def _set_parecer_ia_status(result: Dict[str, Any], status: str, erro: Optional[str] = None) -> None:
    result["parecer_ia_status"] = {
        "status": status,
        "atualizado_em": _now().isoformat(),
        "erro": erro,
    }


async def _run_parecer_ia_job(submission_id: str) -> None:
    """Gera o PARECER DA IA por questão para um aluno (1 chamada de LLM cobrindo
    todas as questões), a partir da resolução transcrita — já conferida pelo
    professor. Não dá nota: é sugestão de leitura pedagógica que aparece na
    esteira e, depois do finalize, entra na fusão com o parecer do professor.

    Falhar aqui é tolerável: a correção manual segue normalmente sem sugestão.
    """
    last_error: Optional[Exception] = None

    for attempt in range(_MAX_RETRIES):
        async with AsyncSessionLocal() as db:
            row = await db.get(SubmissionDB, submission_id)
            if not row or not row.result_json:
                return
            if row.status == SubmissionStatus.FINALIZADA.value:
                return  # já finalizada: a fusão roda sem a sugestão
            try:
                result = json.loads(row.result_json)
                questoes = result.get("questoes") or []
                if not questoes:
                    return
                if attempt == 0:
                    _set_parecer_ia_status(result, "gerando")
                    row.result_json = json.dumps(result, ensure_ascii=False)
                    row.updated_at = _now()
                    await db.commit()

                meta = {
                    "nome_aluno": result.get("nome_aluno"),
                    "exam_title": result.get("exam_title") or result.get("id_prova"),
                    "subject_name": result.get("disciplina"),
                }
                pareceres = await asyncio.to_thread(gerar_pareceres_aluno, meta, questoes)
            except Exception as e:
                last_error = e
                logger.warning(
                    "Falha no parecer da IA da submission %s (tentativa %d/%d): %s",
                    submission_id, attempt + 1, _MAX_RETRIES, e,
                )
            else:
                # Recarrega: o professor pode ter salvo nota/parecer durante a
                # chamada do LLM. Mesclamos APENAS a chave `parecer_ia`.
                if pareceres:
                    async with AsyncSessionLocal() as db2:
                        fresh = await db2.get(SubmissionDB, submission_id)
                        if not fresh or not fresh.result_json:
                            return
                        if fresh.status == SubmissionStatus.FINALIZADA.value:
                            return  # finalizou no meio: não mexe mais
                        atual = json.loads(fresh.result_json)
                        for q in atual.get("questoes") or []:
                            bloco = pareceres.get(str(q.get("id_questao")))
                            if bloco:
                                q["parecer_ia"] = bloco
                        _set_parecer_ia_status(atual, "pronto")
                        fresh.result_json = json.dumps(atual, ensure_ascii=False)
                        fresh.updated_at = _now()
                        await db2.commit()
                return  # sucesso

        if attempt < _MAX_RETRIES - 1:
            await asyncio.sleep(_RETRY_DELAYS[attempt])

    # Falhou todas as tentativas: marca o status e segue — sem bloquear a correção.
    async with AsyncSessionLocal() as db:
        row = await db.get(SubmissionDB, submission_id)
        if row and row.result_json and row.status != SubmissionStatus.FINALIZADA.value:
            result = json.loads(row.result_json)
            _set_parecer_ia_status(result, "erro", f"Falhou após {_MAX_RETRIES} tentativas.")
            row.result_json = json.dumps(result, ensure_ascii=False)
            row.updated_at = _now()
            await db.commit()
    logger.error("Parecer da IA da submission %s falhou: %s", submission_id, last_error)


# ── Job da FUSÃO (parecer do professor + parecer da IA) ─────────────────────
async def _run_fusao_job(submission_id: str) -> None:
    """Funde, por questão, o parecer do professor com a análise da IA num texto
    único que intensifica o que ambos enxergaram. Roda depois do finalize; a
    fusão é o insumo dos insights — o parecer original do professor permanece
    intocado em `final.parecer`.

    Ao terminar (com sucesso OU falha) agenda os insights: uma fusão que falha
    não pode segurar o resto da cadeia — os insights caem no parecer do
    professor via coalesce.
    """
    last_error: Optional[Exception] = None
    application_id: Optional[str] = None
    ctx_aluno: Optional[Dict[str, Any]] = None

    try:
        for attempt in range(_MAX_RETRIES):
            async with AsyncSessionLocal() as db:
                row = await db.get(SubmissionDB, submission_id)
                if not row or not row.result_json:
                    return
                if row.status != SubmissionStatus.FINALIZADA.value:
                    return  # só funde prova finalizada
                try:
                    payload = json.loads(row.payload_json)
                    result = json.loads(row.result_json)
                    application_id = payload.get("exam_application_id")
                    questoes = result.get("questoes") or []
                    if not questoes:
                        return

                    itens = []
                    for q in questoes:
                        final = q.get("final") or {}
                        itens.append({
                            "id_questao": str(q.get("id_questao")),
                            "questao": f"{q.get('numero')}{q.get('item_label') or ''}",
                            "parecer_professor": final.get("parecer") or final.get("feedback_professor") or "",
                            "parecer_ia": (q.get("parecer_ia") or {}).get("parecer") or "",
                        })

                    meta = {
                        "nome_aluno": result.get("nome_aluno"),
                        "exam_title": result.get("exam_title") or result.get("id_prova"),
                    }
                    fusoes = await asyncio.to_thread(fundir_pareceres, meta, itens)
                except Exception as e:
                    last_error = e
                    logger.warning(
                        "Falha na fusão da submission %s (tentativa %d/%d): %s",
                        submission_id, attempt + 1, _MAX_RETRIES, e,
                    )
                else:
                    if fusoes:
                        await _persistir_fusao(submission_id, fusoes)
                    ctx_aluno = await _ctx_aluno_para_insight(submission_id)
                    return  # sucesso

            if attempt < _MAX_RETRIES - 1:
                await asyncio.sleep(_RETRY_DELAYS[attempt])

        logger.error("Fusão da submission %s falhou: %s", submission_id, last_error)
        ctx_aluno = await _ctx_aluno_para_insight(submission_id)
    finally:
        if application_id:
            _schedule_insights(application_id)
        if ctx_aluno:
            _schedule_student_insight(**ctx_aluno)


async def _persistir_fusao(submission_id: str, fusoes: Dict[str, str]) -> None:
    """Grava a fusão no result_json e re-sincroniza `question_reviews`.
    Recarrega a linha (o professor pode ter mexido durante a chamada do LLM) e
    mescla APENAS as chaves da fusão — `final.parecer` nunca é tocado."""
    async with AsyncSessionLocal() as db:
        row = await db.get(SubmissionDB, submission_id)
        if not row or not row.result_json:
            return
        payload = json.loads(row.payload_json)
        result = json.loads(row.result_json)
        agora = _now().isoformat()
        for q in result.get("questoes") or []:
            texto = fusoes.get(str(q.get("id_questao")))
            if texto:
                final = q.setdefault("final", {})
                final["parecer_fusao"] = texto
                final["fusao_gerado_em"] = agora
                final["fusao_versao_prompt"] = FUSAO_PROMPT_VERSION
        row.result_json = json.dumps(result, ensure_ascii=False)
        row.updated_at = _now()
        await db.commit()

        try:
            ctx = await _ensure_review_context(db, row, payload)
            if ctx:
                rows_qr = _build_question_review_rows(
                    payload, ctx, result.get("questoes") or [], submission_id, finalizado=True
                )
                await _sb_upsert_question_reviews(rows_qr)
        except Exception:
            logger.exception(
                "Fusão gravada no SQLite mas falhou ao sincronizar question_reviews (%s)",
                submission_id,
            )


async def _ctx_aluno_para_insight(submission_id: str) -> Optional[Dict[str, Any]]:
    """Coordenadas do aluno para agendar o insight individual."""
    async with AsyncSessionLocal() as db:
        row = await db.get(SubmissionDB, submission_id)
        if not row:
            return None
        payload = json.loads(row.payload_json)
        ctx = await _ensure_review_context(db, row, payload)
        if not ctx or not ctx.get("class_id") or not ctx.get("subject_id"):
            return None
        return {
            "student_id": payload.get("id_aluno"),
            "class_id": ctx.get("class_id"),
            "subject_id": ctx.get("subject_id"),
            "school_id": payload.get("id_escola"),
            "teacher_id": payload.get("id_professor"),
        }


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.get("/submissions/{submission_id}")
async def get_submission(
    submission_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """
    Retorna status + payload básico + result (se existir).
    Regra de negócio (front): aluno só vê notas quando FINALIZADA.
    """
    row = await _get_submission_or_404(db, submission_id)
    payload = json.loads(row.payload_json)
    result = json.loads(row.result_json) if row.result_json else None

    # URL assinada do PDF escaneado do aluno (para a tela de correção manual).
    scan_url = None
    scan_path = payload.get("scan_storage_path") or ""
    if "/" in scan_path:
        bucket, _, obj = scan_path.partition("/")
        scan_url = await _sb_storage_sign(bucket, obj)

    return {
        "submission_id": row.submission_id,
        "status": row.status,
        "id_escola": payload["id_escola"],
        "nome_escola": payload.get("nome_escola"),
        "id_professor": payload["id_professor"],
        "nome_professor": payload.get("nome_professor"),
        "id_prova": payload["id_prova"],
        "id_aluno": payload["id_aluno"],
        "nome_aluno": payload["nome_aluno"],
        "turma": payload["turma"],
        "scan_url": scan_url,
        "result": result,
        "error_message": row.error_message,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(),
    }


@app.get("/teacher/submissions")
@limiter.limit("30/minute")
async def teacher_list_submissions(
    request: Request,
    id_escola: str = Query(...),
    id_professor: str = Query(...),
    status: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """
    Lista submissões do professor — filtragem via SQL (não em memória).
    Se autenticado via JWT, verifica que o professor é o próprio usuário.
    """
    # Autorização: professor só pode ver suas próprias submissions
    if auth.user_id and auth.user_id != id_professor:
        raise HTTPException(
            status_code=403,
            detail="Você só pode consultar suas próprias submissions.",
        )

    stmt = select(SubmissionDB)
    if status:
        stmt = stmt.where(SubmissionDB.status == status)
    stmt = stmt.order_by(desc(SubmissionDB.created_at))

    rows = (await db.execute(stmt)).scalars().all()

    items: List[Dict[str, Any]] = []

    for row in rows:
        payload = json.loads(row.payload_json)
        # Filter by id_escola and id_professor from payload JSON
        if payload.get("id_escola") != id_escola or payload.get("id_professor") != id_professor:
            continue
        result = json.loads(row.result_json) if row.result_json else None

        has_human_review_flag = False
        total_questoes = 0
        total_nota_ia = 0.0
        total_nota_final = 0.0

        if result:
            questoes = result.get("questoes", [])
            # Conta questões-pai: itens (a, b, c) de uma questão composta
            # compartilham o `numero` e contam como uma só. Resultados legados
            # (sem item_label) caem no `else` e contam normalmente.
            _grupos_vistos: set = set()
            for q in questoes:
                if q.get("needs_human_review") is True:
                    has_human_review_flag = True
                ia = q.get("ia") or {}
                final = q.get("final") or {}
                total_nota_ia += float(ia.get("nota_ia", 0) or 0)
                total_nota_final += float(final.get("nota_final", 0) or 0)
                if q.get("item_label") and q.get("numero") is not None:
                    if q["numero"] not in _grupos_vistos:
                        _grupos_vistos.add(q["numero"])
                        total_questoes += 1
                else:
                    total_questoes += 1

        items.append({
            "submission_id": row.submission_id,
            "status": row.status,
            "id_escola": payload.get("id_escola"),
            "nome_escola": payload.get("nome_escola"),
            "id_professor": payload.get("id_professor"),
            "nome_professor": payload.get("nome_professor"),
            "id_prova": payload.get("id_prova"),
            "exam_application_id": payload.get("exam_application_id"),
            "exam_title": payload.get("exam_title"),
            "id_aluno": payload.get("id_aluno"),
            "nome_aluno": payload.get("nome_aluno"),
            "turma": payload.get("turma"),
            "has_human_review_flag": has_human_review_flag,
            "total_questoes": total_questoes,
            "total_nota_ia": round(total_nota_ia, 2),
            "total_nota_final": round(total_nota_final, 2),
            "result": result,
            "error_message": row.error_message,
            "created_at": row.created_at.isoformat(),
            "updated_at": row.updated_at.isoformat(),
        })

    items = items[:limit]
    return {"items": items, "count": len(items)}


def _validar_completude(questoes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Pendências para finalizar a correção manual: TODA questão (objetiva e
    discursiva) precisa de nota E parecer do professor — o parecer é o insumo
    da IA de insights. Aceita `feedback_professor` de resultados legados."""
    pendencias: List[Dict[str, Any]] = []
    for q in questoes:
        final = q.get("final") or {}
        faltando: List[str] = []
        if final.get("nota_final") is None:
            faltando.append("nota")
        parecer = final.get("parecer") or final.get("feedback_professor") or ""
        if not str(parecer).strip():
            faltando.append("parecer")
        if faltando:
            pendencias.append({
                "id_questao": q.get("id_questao"),
                "numero": q.get("numero"),
                "item_label": q.get("item_label"),
                "faltando": faltando,
            })
    return pendencias


def _build_question_review_rows(
    payload: Dict[str, Any],
    ctx: Dict[str, Any],
    questoes: List[Dict[str, Any]],
    submission_id: str,
    *,
    finalizado: bool,
) -> List[Dict[str, Any]]:
    """Monta as linhas de `question_reviews` (Supabase) a partir das questões do
    result_json. `ctx` = {class_id, subject_id, exam_instance_id} resolvido por
    `_ensure_review_context`."""
    rows: List[Dict[str, Any]] = []
    for q in questoes:
        final = q.get("final") or {}
        parecer = final.get("parecer") or final.get("feedback_professor") or None
        if isinstance(parecer, str):
            parecer = parecer.strip() or None
        rows.append({
            "school_id": payload.get("id_escola"),
            "class_id": ctx.get("class_id"),
            "subject_id": ctx.get("subject_id"),
            "exam_application_id": payload.get("exam_application_id"),
            "exam_instance_id": ctx.get("exam_instance_id"),
            "exam_question_id": q.get("id_questao"),
            "student_id": payload.get("id_aluno"),
            "teacher_id": payload.get("id_professor"),
            "submission_id": submission_id,
            "question_number": q.get("numero"),
            "item_label": q.get("item_label"),
            "tipo_questao": q.get("tipo_questao"),
            "nota": final.get("nota_final"),
            "valor_maximo": q.get("valor_maximo") or 0,
            # `parecer` é sempre o ORIGINAL do professor (auditoria); a análise
            # da IA e a fusão vão em colunas próprias. Os insights leem a fusão.
            "parecer": parecer,
            "parecer_ia": ((q.get("parecer_ia") or {}).get("parecer") or None),
            "parecer_fusao": (final.get("parecer_fusao") or None),
            "finalizado": finalizado,
            "revisado_em": final.get("revisado_em"),
        })
    return rows


@app.patch(
    "/teacher/submissions/{submission_id}/questions/{id_questao}",
)
async def teacher_patch_question(
    submission_id: str,
    id_questao: str,
    patch: TeacherPatchQuestion,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Correção manual de UMA questão: salva nota e/ou parecer do professor.
    Campo ausente (None) não sobrescreve o valor já salvo — permite salvar só o
    parecer ou só a nota. Faz upsert best-effort em `question_reviews` (Supabase);
    o finalize refaz o sync completo e é o ponto de consistência."""
    row = await _get_submission_or_404(db, submission_id)
    payload = json.loads(row.payload_json)

    # Autorização: professor só pode editar suas próprias submissions
    if auth.user_id and payload.get("id_professor") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Sem permissão para editar esta submission.",
        )

    if row.status == SubmissionStatus.FINALIZADA.value:
        raise HTTPException(status_code=400, detail="Prova já finalizada; não pode editar.")
    if not row.result_json:
        raise HTTPException(status_code=400, detail="Ainda não há leitura para corrigir.")

    parecer_in = patch.parecer if patch.parecer is not None else patch.feedback_professor
    if patch.nota_final is None and parecer_in is None:
        raise HTTPException(
            status_code=400,
            detail="Nada para salvar: envie nota_final e/ou parecer.",
        )

    data = json.loads(row.result_json)

    alvo: Optional[Dict[str, Any]] = None
    for q in data["questoes"]:
        if q["id_questao"] == id_questao:
            alvo = q
            break
    if alvo is None:
        raise HTTPException(status_code=404, detail="Questão não encontrada na submission.")

    final = alvo.setdefault("final", {})
    if patch.nota_final is not None:
        valor_maximo = float(alvo.get("valor_maximo", 0))
        if patch.nota_final < 0:
            raise HTTPException(
                status_code=400,
                detail="nota_final não pode ser negativa.",
            )
        if patch.nota_final > valor_maximo:
            raise HTTPException(
                status_code=400,
                detail=f"nota_final ({patch.nota_final}) excede o valor máximo da questão ({valor_maximo}).",
            )
        final["nota_final"] = patch.nota_final
    if parecer_in is not None:
        parecer_limpo = parecer_in.strip() or None
        final["parecer"] = parecer_limpo
        # Compat: telas/resultados antigos leem `feedback_professor`.
        final["feedback_professor"] = parecer_limpo
    final["ajustada"] = True
    final["revisor_id"] = patch.revisor_id
    final["revisado_em"] = _now().isoformat()

    row.result_json = json.dumps(data, ensure_ascii=False)
    row.status = SubmissionStatus.EM_REVISAO_PROFESSOR.value
    row.updated_at = _now()
    await db.commit()

    questoes = data.get("questoes") or []
    pendencias = _validar_completude(questoes)
    progresso = {"corrigidas": len(questoes) - len(pendencias), "total": len(questoes)}

    # Dual-write best-effort no Supabase (falha não bloqueia a correção).
    if payload.get("tipo") == "prova_fisica":
        try:
            ctx = await _ensure_review_context(db, row, payload)
            if ctx:
                rows_qr = _build_question_review_rows(
                    payload, ctx, [alvo], row.submission_id, finalizado=False
                )
                await _sb_upsert_question_reviews(rows_qr)
        except Exception as exc:
            logger.warning(
                "Dual-write de question_reviews falhou (%s / questão %s): %s",
                submission_id, id_questao, exc,
            )

    return {"ok": True, "progresso": progresso}


def _flatten_question_for_review(q: Dict[str, Any]) -> Dict[str, Any]:
    """Achata uma questão do result_json (com `ia`/`final` aninhados) para o formato
    PLANO que a janela de conferência (scan-review) consome. Fonte única de verdade
    do shape, reusada pelo GET scan-review e pelo PATCH de interpretação."""
    ia = q.get("ia") or {}
    final = q.get("final") or {}
    return {
        "id_questao": q.get("id_questao"),
        "numero": q.get("numero"),
        "item_label": q.get("item_label"),
        "tipo_questao": q.get("tipo_questao"),
        "enunciado": q.get("enunciado") or "",
        "group_context": q.get("group_context"),
        "gabarito": q.get("gabarito"),
        "gabarito_imagem": q.get("gabarito_imagem"),
        "transcricao": ia.get("transcricao"),
        "letras_detectadas": ia.get("letras_detectadas"),
        "precisao_leitura": ia.get("precisao_leitura"),
        "confianca": ia.get("confianca"),
        "nota_ia": ia.get("nota_ia"),
        "valor_maximo": q.get("valor_maximo"),
        "ajustada": final.get("ajustada", False),
        "nota_final": final.get("nota_final"),
        "editado_por_professor": ia.get("editado_por_professor", False),
        "needs_human_review": q.get("needs_human_review", False),
    }


@app.patch("/teacher/submissions/{submission_id}/questions/{id_questao}/interpretacao")
@limiter.limit("30/minute")
async def teacher_save_interpretation(
    request: Request,
    submission_id: str,
    id_questao: str,
    body: TeacherRegradeQuestion,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Salva a LEITURA conferida pelo professor de UMA questão — apenas a
    INTERPRETAÇÃO (transcrição discursiva ou marcação da objetiva), SEM dar nota.
    A nota só é calculada depois, quando o professor clicar em "Seguir para
    correção". Não muda o status para 'em revisão' nem mexe em nota_ia/nota_final."""
    from pipeline.corrector import _estimate_precision

    row = await _get_submission_or_404(db, submission_id)

    # Autorização: professor só pode editar suas próprias submissions.
    if auth.user_id:
        payload = json.loads(row.payload_json)
        if payload.get("id_professor") != auth.user_id:
            raise HTTPException(
                status_code=403,
                detail="Sem permissão para editar esta submission.",
            )

    if row.status == SubmissionStatus.FINALIZADA.value:
        raise HTTPException(status_code=400, detail="Prova já finalizada; não pode editar.")
    if not row.result_json:
        raise HTTPException(status_code=400, detail="Ainda não há leitura da IA para conferir.")

    data = json.loads(row.result_json)
    q = next(
        (x for x in data.get("questoes", []) if x.get("id_questao") == id_questao),
        None,
    )
    if q is None:
        raise HTTPException(status_code=404, detail="Questão não encontrada na submission.")

    tipo = q.get("tipo_questao")
    ia = q.setdefault("ia", {})

    if tipo == "multipla_escolha":
        marcadas = {str(l).strip().lower() for l in (body.letras or []) if str(l).strip()}
        marcadas_str = ",".join(sorted(marcadas)) if marcadas else ""
        ia["transcricao"] = f"Marcação detectada: {marcadas_str or '(em branco)'}"
        ia["letras_detectadas"] = sorted(marcadas)
        ia["precisao_leitura"] = 1.0 if marcadas else 0.5
        ia["editado_por_professor"] = True
        q["needs_human_review"] = not marcadas
    else:
        transcricao = (body.transcricao or "").strip()
        ia["transcricao"] = transcricao
        ia["precisao_leitura"] = _estimate_precision(transcricao) if transcricao else 0.0
        ia["editado_por_professor"] = True
        q["needs_human_review"] = (
            (ia["precisao_leitura"] < 0.75)
            or ("[ILEGÍVEL]" in transcricao.upper())
            or (not transcricao)
        )

    # Importante: NÃO mexe em nota_ia / final.nota_final / status. A nota só nasce
    # na fase de correção ("Seguir para correção").
    row.result_json = json.dumps(data, ensure_ascii=False)
    row.updated_at = _now()
    await db.commit()

    # Devolve no MESMO shape plano do scan-review para o front atualizar na hora.
    return _flatten_question_for_review(q)


@app.post(
    "/teacher/submissions/{submission_id}/finalize",
)
async def teacher_finalize(
    submission_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Finaliza a correção MANUAL de um aluno: valida completude (nota + parecer
    em TODAS as questões), sincroniza o resultado com o Supabase
    (`question_reviews` + `exam_instances.status` + `correction_finals`) e trava
    alterações. O sync é o ponto de consistência dos dashboards; se o Supabase
    falhar, nada se perde — o professor tenta finalizar de novo."""
    row = await _get_submission_or_404(db, submission_id)
    payload = json.loads(row.payload_json)

    # Autorização: professor só pode finalizar suas próprias submissions
    if auth.user_id and payload.get("id_professor") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Sem permissão para finalizar esta submission.",
        )

    if not row.result_json:
        raise HTTPException(status_code=400, detail="Não há correção para finalizar.")
    if row.status == SubmissionStatus.FINALIZADA.value:
        return {"submission_id": submission_id, "status": row.status}

    data = json.loads(row.result_json)
    questoes = data.get("questoes") or []

    if payload.get("tipo") == "prova_fisica":
        pendencias = _validar_completude(questoes)
        if pendencias:
            raise HTTPException(
                status_code=400,
                detail={
                    "message": "Correção incompleta: toda questão precisa de nota e parecer do professor.",
                    "pendencias": pendencias,
                },
            )

        ctx = await _ensure_review_context(db, row, payload)
        if not ctx:
            raise HTTPException(
                status_code=502,
                detail="Não foi possível resolver turma/instância no Supabase para sincronizar. Tente novamente.",
            )

        total_score = round(
            sum(float((q.get("final") or {}).get("nota_final") or 0) for q in questoes), 2
        )
        # SEM o parecer: correction_finals é legível pelo aluno quando a instância
        # é aprovada (policy pré-existente). O parecer é insumo dos insights e
        # fica só em question_reviews (professor/insights — aluno não lê).
        per_question = [
            {
                "exam_question_id": q.get("id_questao"),
                "numero": q.get("numero"),
                "item_label": q.get("item_label"),
                "tipo_questao": q.get("tipo_questao"),
                "nota": (q.get("final") or {}).get("nota_final"),
                "valor_maximo": q.get("valor_maximo"),
            }
            for q in questoes
        ]
        try:
            rows_qr = _build_question_review_rows(
                payload, ctx, questoes, row.submission_id, finalizado=True
            )
            await _sb_upsert_question_reviews(rows_qr)
            await _sb_upsert_correction_final(
                ctx["exam_instance_id"], total_score, per_question, payload.get("id_professor")
            )
            await _sb_patch(
                f"{SUPABASE_URL}/rest/v1/exam_instances?id=eq.{ctx['exam_instance_id']}",
                {"status": "approved"},
            )
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Falha ao sincronizar finalize da submission %s", submission_id)
            raise HTTPException(
                status_code=502,
                detail="Falha ao sincronizar a correção com o banco. Nada foi perdido — tente finalizar novamente.",
            ) from exc

    row.status = SubmissionStatus.FINALIZADA.value
    row.updated_at = _now()
    await db.commit()

    # A fusão (parecer do professor + análise da IA) roda antes dos insights e,
    # ao terminar, é ela quem os agenda — assim o insight já lê o texto fundido.
    application_id = payload.get("exam_application_id")
    if payload.get("tipo") == "prova_fisica" and application_id:
        _dispatch_bg(_run_fusao_job(submission_id))

    return {"submission_id": submission_id, "status": row.status}


@app.post("/teacher/submissions/{submission_id}/retry")
@limiter.limit("10/minute")
async def teacher_retry_submission(
    request: Request,
    submission_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Reprocessa a LEITURA de uma submission (re-interpreta do zero). Útil quando
    o scan foi reenviado ou a leitura falhou. ATENÇÃO: apaga o result_json atual —
    notas/pareceres já dados naquela prova são perdidos (o front deve confirmar).
    Não re-processa provas já finalizadas (notas publicadas)."""
    row = await _get_submission_or_404(db, submission_id)

    # Autorização: professor só pode reenviar suas próprias submissions
    if auth.user_id:
        payload = json.loads(row.payload_json)
        if payload.get("id_professor") != auth.user_id:
            raise HTTPException(
                status_code=403,
                detail="Sem permissão para reenviar esta submission.",
            )

    _RETRY_OK = {
        SubmissionStatus.ERRO.value,
        SubmissionStatus.INTERPRETADA.value,
        SubmissionStatus.CORRIGIDA_PELA_IA.value,
        SubmissionStatus.EM_REVISAO_PROFESSOR.value,
    }
    if row.status not in _RETRY_OK:
        raise HTTPException(
            status_code=400,
            detail=f"Não é possível re-processar agora. Status atual: {row.status}",
        )

    payload = json.loads(row.payload_json)
    if payload.get("tipo") != "prova_fisica":
        raise HTTPException(
            status_code=400,
            detail="Fluxo de submissão digital foi descontinuado; apenas provas físicas são reprocessáveis.",
        )

    row.error_message = None
    row.status = SubmissionStatus.INTERPRETANDO_IA.value
    row.result_json = None
    row.updated_at = _now()
    await db.commit()
    _dispatch_bg(_run_phys_job(submission_id))
    return {"submission_id": submission_id, "status": row.status}


@app.post("/teacher/submissions/{submission_id}/parecer-ia/regenerate")
@limiter.limit("10/minute")
async def teacher_regenerate_parecer_ia(
    request: Request,
    submission_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Refaz a análise da IA sobre a resolução deste aluno (só a sugestão —
    não toca nas notas nem nos pareceres do professor). Usado quando a geração
    falhou. Não roda em prova já finalizada."""
    row = await _get_submission_or_404(db, submission_id)
    payload = json.loads(row.payload_json)

    if auth.user_id and payload.get("id_professor") != auth.user_id:
        raise HTTPException(status_code=403, detail="Sem permissão para esta submission.")
    if payload.get("tipo") != "prova_fisica":
        raise HTTPException(status_code=400, detail="Disponível apenas para provas físicas.")
    if row.status == SubmissionStatus.FINALIZADA.value:
        raise HTTPException(status_code=400, detail="Prova já finalizada.")
    if not row.result_json:
        raise HTTPException(status_code=400, detail="Submissão sem leitura para analisar.")

    _dispatch_bg(_run_parecer_ia_job(submission_id))
    return {"ok": True, "submission_id": submission_id}


@app.delete("/teacher/submissions/{submission_id}")
async def teacher_delete_submission(
    submission_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Apaga uma submission (a nota/correção de um aluno). Útil para remover uma
    correção errada e poder reescanear/reenviar a prova daquele aluno. Também
    limpa o espelho no Supabase (question_reviews/correction_finals) para não
    deixar pareceres/notas órfãos contaminando dashboards e insights."""
    row = await _get_submission_or_404(db, submission_id)
    payload = json.loads(row.payload_json)

    # Autorização: professor só pode apagar suas próprias submissions
    if auth.user_id and payload.get("id_professor") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Sem permissão para apagar esta submission.",
        )

    # Best-effort: remove o espelho no Supabase antes de apagar o local.
    application_id = payload.get("exam_application_id")
    if payload.get("tipo") == "prova_fisica" and SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY:
        try:
            ctx = await _ensure_review_context(db, row, payload)
            if ctx and ctx.get("exam_instance_id"):
                inst_id = ctx["exam_instance_id"]
                await _sb_delete(
                    f"{SUPABASE_URL}/rest/v1/question_reviews?exam_instance_id=eq.{inst_id}"
                )
                await _sb_delete(
                    f"{SUPABASE_URL}/rest/v1/correction_finals?exam_instance_id=eq.{inst_id}"
                )
                await _sb_patch(
                    f"{SUPABASE_URL}/rest/v1/exam_instances?id=eq.{inst_id}",
                    {"status": "submitted"},
                )
        except Exception as exc:
            logger.warning(
                "Não foi possível limpar o espelho Supabase da submission %s: %s",
                submission_id, exc,
            )

    await db.delete(row)
    await db.commit()

    # Os insights da aplicação mudaram de base — regenera.
    if payload.get("tipo") == "prova_fisica" and application_id:
        _schedule_insights(application_id)

    return {"submission_id": submission_id, "deleted": True}


# ─────────────────────────────────────────────────────────────────────────────
# ── Essay Correction Endpoints ────────────────────────────────────────────────
# ─────────────────────────────────────────────────────────────────────────────

from pipeline.essay_corrector import correct_essay_background
from pipeline.print_pdfs import (
    PrintExam,
    PrintItem,
    PrintQuestion,
    PrintStudent,
    build_application_pdf,
)
from pipeline.scan_split import split_scanned_pdf

SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")


def _sb_headers() -> Dict[str, str]:
    return {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


async def _sb_get(url: str) -> Any:
    r = await _get_http_client().get(url, headers=_sb_headers())
    r.raise_for_status()
    return r.json()


async def _sb_patch(url: str, payload: Dict[str, Any]) -> Any:
    r = await _get_http_client().patch(url, headers=_sb_headers(), json=payload)
    r.raise_for_status()
    return r.json()


async def _sb_post(url: str, payload: Dict[str, Any]) -> Any:
    r = await _get_http_client().post(url, headers=_sb_headers(), json=payload)
    r.raise_for_status()
    return r.json()


async def _sb_delete(url: str) -> None:
    r = await _get_http_client().delete(url, headers=_sb_headers())
    r.raise_for_status()


async def _sb_storage_upload(
    bucket: str,
    path: str,
    content: bytes,
    content_type: str = "application/octet-stream",
) -> str:
    """Sobe um arquivo para o Supabase Storage via REST API e retorna o
    caminho `{bucket}/{path}`. Faz upsert por padrão."""
    url = f"{SUPABASE_URL}/storage/v1/object/{bucket}/{path}"
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": content_type,
        "x-upsert": "true",
        "Cache-Control": "3600",
    }
    r = await _get_http_client().post(url, headers=headers, content=content)
    if r.status_code >= 400:
        # POST falha se objeto existe sem o `x-upsert`; tentamos PUT para sobrescrever.
        r = await _get_http_client().put(url, headers=headers, content=content)
    r.raise_for_status()
    return f"{bucket}/{path}"


async def _sb_storage_sign(bucket: str, path: str, expires_in: int = 3600) -> Optional[str]:
    """Gera uma URL assinada (temporária) para um objeto PRIVADO do Storage.
    Retorna None se o objeto não existir (404) ou em caso de falha."""
    url = f"{SUPABASE_URL}/storage/v1/object/sign/{bucket}/{path}"
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    try:
        r = await _get_http_client().post(url, headers=headers, json={"expiresIn": expires_in})
    except Exception as exc:
        logger.warning("Erro ao assinar URL de %s/%s: %s", bucket, path, exc)
        return None
    if r.status_code == 404:
        return None
    if r.status_code >= 400:
        logger.warning("Falha ao assinar URL de %s/%s: %s", bucket, path, r.text[:200])
        return None
    signed = (r.json() or {}).get("signedURL")
    if not signed:
        return None
    # signedURL vem relativo (ex.: "/object/sign/bucket/path?token=...").
    return f"{SUPABASE_URL}/storage/v1{signed}"


# ── Sync da correção manual com o Supabase (question_reviews / finals) ───────

async def _ensure_review_context(
    db: AsyncSession, row: SubmissionDB, payload: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    """Garante `class_id`, `subject_id` e `exam_instance_id` no payload da
    submissão — busca no Supabase na primeira vez e persiste no payload_json
    como cache. Retorna o contexto ou None se não puder ser resolvido."""
    application_id = payload.get("exam_application_id")
    student_id = payload.get("id_aluno")
    if not application_id or not student_id:
        return None

    changed = False
    if not payload.get("class_id") or not payload.get("subject_id"):
        try:
            app_rows = await _sb_get(
                f"{SUPABASE_URL}/rest/v1/exam_applications"
                f"?id=eq.{application_id}"
                f"&select=exam_templates!inner(class_id,subject_id)"
            )
        except Exception as exc:
            logger.warning("Falha ao buscar turma/disciplina da aplicação %s: %s", application_id, exc)
            app_rows = []
        if app_rows:
            tpl = app_rows[0].get("exam_templates") or {}
            if tpl.get("class_id"):
                payload["class_id"] = tpl["class_id"]
                changed = True
            if tpl.get("subject_id"):
                payload["subject_id"] = tpl["subject_id"]
                changed = True

    if not payload.get("exam_instance_id"):
        try:
            inst_rows = await _sb_get(
                f"{SUPABASE_URL}/rest/v1/exam_instances"
                f"?exam_application_id=eq.{application_id}"
                f"&student_id=eq.{student_id}&select=id"
            )
        except Exception as exc:
            logger.warning("Falha ao buscar exam_instance de %s/%s: %s", application_id, student_id, exc)
            inst_rows = []
        if inst_rows:
            payload["exam_instance_id"] = inst_rows[0]["id"]
            changed = True

    if changed:
        row.payload_json = json.dumps(payload, ensure_ascii=False)
        row.updated_at = _now()
        await db.commit()

    if payload.get("class_id") and payload.get("exam_instance_id"):
        return {
            "class_id": payload["class_id"],
            "subject_id": payload.get("subject_id"),
            "exam_instance_id": payload["exam_instance_id"],
        }
    return None


async def _sb_upsert_question_reviews(rows_qr: List[Dict[str, Any]]) -> None:
    """Upsert em `question_reviews` (chave: exam_instance_id + exam_question_id)."""
    if not rows_qr:
        return
    url = (
        f"{SUPABASE_URL}/rest/v1/question_reviews"
        f"?on_conflict=exam_instance_id,exam_question_id"
    )
    headers = _sb_headers()
    headers["Prefer"] = "resolution=merge-duplicates,return=minimal"
    r = await _get_http_client().post(url, headers=headers, json=rows_qr)
    r.raise_for_status()


async def _sb_upsert_correction_final(
    exam_instance_id: str,
    total_score: float,
    per_question_json: List[Dict[str, Any]],
    teacher_id: Optional[str],
) -> None:
    """Upsert em `correction_finals` (chave: exam_instance_id) — é o que os
    dashboards (turma/staff) leem para médias e distribuição."""
    url = f"{SUPABASE_URL}/rest/v1/correction_finals?on_conflict=exam_instance_id"
    headers = _sb_headers()
    headers["Prefer"] = "resolution=merge-duplicates,return=minimal"
    row = {
        "exam_instance_id": exam_instance_id,
        "total_score": total_score,
        "per_question_json": per_question_json,
        "approved_by_teacher_id": teacher_id,
        "approved_at": _now().isoformat(),
    }
    r = await _get_http_client().post(url, headers=headers, json=[row])
    r.raise_for_status()


# ── Insights automáticos por turma (agregação IA dos pareceres) ──────────────

from pipeline.insights import (
    INSIGHT_PROMPT_VERSION,
    MODEL_DEFAULT as INSIGHTS_MODEL,
    gerar_insight_aluno,
    gerar_insight_avaliacao,
    gerar_insight_consolidado,
)

_insight_timers: Dict[str, asyncio.Task] = {}
_insights_running: set = set()   # aplicações com job de insights em execução
_insights_rerun: set = set()     # finalize chegou durante um job → roda de novo ao terminar
_INSIGHTS_DEBOUNCE_SECONDS = 90
_INSIGHTS_STALE_MINUTES = 10


def _schedule_insights(application_id: str) -> None:
    """Geração automática dos insights com DEBOUNCE por aplicação: cada
    finalize cancela o TIMER anterior (nunca um job em execução) e reagenda —
    finalizar a turma inteira em sequência gera UMA chamada de IA, não N.
    Se um job já está rodando, marca rerun para regenerar com os dados novos
    assim que ele terminar (cancelar no meio deixaria status='gerando' preso)."""
    if application_id in _insights_running:
        _insights_rerun.add(application_id)
        return
    prev = _insight_timers.get(application_id)
    if prev and not prev.done():
        prev.cancel()
    task = asyncio.create_task(_insights_debounced(application_id))
    _insight_timers[application_id] = task
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)
    task.add_done_callback(lambda t: (
        _insight_timers.pop(application_id, None)
        if _insight_timers.get(application_id) is t else None
    ))


async def _insights_debounced(application_id: str) -> None:
    try:
        if await _all_phys_finalized(application_id):
            await asyncio.sleep(2)  # folga para finalizes em sequência imediata
        else:
            await asyncio.sleep(_INSIGHTS_DEBOUNCE_SECONDS)
    except asyncio.CancelledError:
        return  # um finalize mais novo reagendou o timer — só a ESPERA é cancelável

    _insights_running.add(application_id)
    try:
        await asyncio.shield(_run_insights_job(application_id))
    except asyncio.CancelledError:
        pass  # shield mantém o job vivo; só este wrapper foi cancelado
    except Exception:
        logger.exception("Job de insights falhou (aplicação %s)", application_id)
    finally:
        _insights_running.discard(application_id)
        if application_id in _insights_rerun:
            _insights_rerun.discard(application_id)
            _schedule_insights(application_id)


async def _all_phys_finalized(application_id: str) -> bool:
    """True se TODAS as submissões físicas desta aplicação estão finalizadas
    (e existe pelo menos uma)."""
    async with AsyncSessionLocal() as db:
        res = await db.execute(
            select(SubmissionDB).where(SubmissionDB.payload_json.like(f"%{application_id}%"))
        )
        found = False
        for row in res.scalars().all():
            try:
                payload = json.loads(row.payload_json)
            except (ValueError, TypeError):
                continue
            if (
                payload.get("exam_application_id") != application_id
                or payload.get("tipo") != "prova_fisica"
            ):
                continue
            found = True
            if row.status != SubmissionStatus.FINALIZADA.value:
                return False
        return found


def _insight_gerando_recente(updated_at: Optional[str]) -> bool:
    if not updated_at:
        return False
    try:
        dt = datetime.fromisoformat(str(updated_at).replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return False
    return (_now() - dt).total_seconds() < _INSIGHTS_STALE_MINUTES * 60


async def _upsert_class_insight_row(
    class_id: str,
    subject_id: Optional[str],
    exam_application_id: Optional[str],
    fields: Dict[str, Any],
) -> None:
    """Upsert manual em `class_insights` (GET → PATCH/POST). Manual porque a
    linha consolidada tem exam_application_id NULL e a inferência de conflito
    do PostgREST com NULL não é confiável."""
    base = f"{SUPABASE_URL}/rest/v1/class_insights"
    subj_f = f"subject_id=eq.{subject_id}" if subject_id else "subject_id=is.null"
    app_f = (
        f"exam_application_id=eq.{exam_application_id}"
        if exam_application_id
        else "exam_application_id=is.null"
    )
    rows = await _sb_get(f"{base}?class_id=eq.{class_id}&{subj_f}&{app_f}&select=id")
    if rows:
        await _sb_patch(f"{base}?id=eq.{rows[0]['id']}", fields)
    else:
        await _sb_post(base, fields)


async def _run_insights_job(application_id: str, force: bool = False) -> None:
    """Gera (ou regenera) o insight da AVALIAÇÃO a partir dos pareceres em
    `question_reviews` e, na sequência, o CONSOLIDADO da turma a partir dos
    insights por avaliação já prontos."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        return

    reviews = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/question_reviews"
        f"?exam_application_id=eq.{application_id}&select=*"
    )
    finalizados = [r for r in reviews if r.get("finalizado")]
    if not finalizados:
        logger.info("Sem pareceres finalizados para gerar insights (app %s).", application_id)
        return

    first = finalizados[0]
    class_id = first.get("class_id")
    subject_id = first.get("subject_id")
    school_id = first.get("school_id")
    teacher_id = first.get("teacher_id")
    if not class_id or not subject_id:
        logger.warning("Insights pulados: reviews sem class_id/subject_id (app %s).", application_id)
        return

    # Guard anti-concorrência: se já há geração recente em andamento, pula.
    existing = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/class_insights"
        f"?class_id=eq.{class_id}&subject_id=eq.{subject_id}"
        f"&exam_application_id=eq.{application_id}&select=id,status,updated_at"
    )
    if (
        existing
        and not force
        and existing[0].get("status") == "gerando"
        and _insight_gerando_recente(existing[0].get("updated_at"))
    ):
        logger.info("Insights já em geração para a aplicação %s — pulando.", application_id)
        return

    # Metadados: título da prova, turma, disciplina, enunciados e nomes.
    meta_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}"
        f"&select=id,exam_templates!inner(id,title,classes!inner(name),subjects(name))"
    )
    template = (meta_rows[0].get("exam_templates") or {}) if meta_rows else {}
    exam_title = template.get("title") or "Avaliação"
    class_name = (template.get("classes") or {}).get("name")
    subject_name = (template.get("subjects") or {}).get("name")
    template_id = template.get("id")

    questoes_meta: Dict[str, Dict[str, Any]] = {}
    if template_id:
        try:
            q_rows = await _sb_get(
                f"{SUPABASE_URL}/rest/v1/exam_questions"
                f"?exam_template_id=eq.{template_id}&select=id,statement"
            )
            questoes_meta = {str(q["id"]): {"enunciado": q.get("statement")} for q in q_rows}
        except Exception as exc:
            logger.warning("Sem enunciados para os insights (app %s): %s", application_id, exc)

    student_names: Dict[str, str] = {}
    try:
        inst_rows = await _sb_get(
            f"{SUPABASE_URL}/rest/v1/exam_instances"
            f"?exam_application_id=eq.{application_id}"
            f"&select=student_id,users!exam_instances_student_id_fkey(name)"
        )
        student_names = {
            i["student_id"]: ((i.get("users") or {}).get("name") or "Aluno") for i in inst_rows
        }
    except Exception as exc:
        logger.warning("Sem nomes de alunos para os insights (app %s): %s", application_id, exc)

    parcial = not await _all_phys_finalized(application_id)
    source_students = len({r.get("student_id") for r in finalizados})
    base_fields = {
        "school_id": school_id,
        "class_id": class_id,
        "subject_id": subject_id,
        "teacher_id": teacher_id,
        "exam_application_id": application_id,
        "scope": "avaliacao",
        "parcial": parcial,
        "source_reviews_count": len(finalizados),
        "source_students_count": source_students,
        "modelo_ia": INSIGHTS_MODEL,
        "versao_prompt": INSIGHT_PROMPT_VERSION,
        "error_message": None,
    }
    await _upsert_class_insight_row(
        class_id, subject_id, application_id, {**base_fields, "status": "gerando"}
    )

    meta = {"exam_title": exam_title, "class_name": class_name, "subject_name": subject_name}
    try:
        insight = await asyncio.to_thread(
            gerar_insight_avaliacao, meta, finalizados, questoes_meta, student_names
        )
        await _upsert_class_insight_row(
            class_id,
            subject_id,
            application_id,
            {
                **base_fields,
                "status": "pronto",
                "insight_json": insight,
                "gerado_em": _now().isoformat(),
            },
        )
        logger.info("Insight da avaliação %s pronto (%d pareceres).", application_id, len(finalizados))
    except Exception as exc:
        logger.exception("Falha ao gerar insight da aplicação %s", application_id)
        await _upsert_class_insight_row(
            class_id,
            subject_id,
            application_id,
            {**base_fields, "status": "erro", "error_message": str(exc)[:500]},
        )
        return

    try:
        await _regen_class_consolidado(
            class_id, subject_id, school_id, teacher_id, class_name, subject_name
        )
    except Exception:
        logger.exception("Falha ao regenerar o consolidado da turma %s", class_id)


# ── Insight POR ALUNO (saúde acadêmica individual) ─────────────────────────
_student_insight_timers: Dict[str, asyncio.Task] = {}
_student_insights_running: set = set()
_student_insights_rerun: set = set()
_STUDENT_INSIGHTS_DEBOUNCE_SECONDS = 30

# Debounce do consolidado: N alunos terminando em sequência não podem disparar
# N regenerações da turma.
_consolidado_timers: Dict[str, asyncio.Task] = {}
_CONSOLIDADO_DEBOUNCE_SECONDS = 60


def _student_key(student_id: str, class_id: str, subject_id: str) -> str:
    return f"{student_id}|{class_id}|{subject_id}"


def _schedule_student_insight(
    student_id: str,
    class_id: str,
    subject_id: str,
    school_id: Optional[str] = None,
    teacher_id: Optional[str] = None,
) -> None:
    """Agenda (com debounce) a regeneração da saúde acadêmica de um aluno —
    mesmo padrão de `_schedule_insights`: cancela o timer anterior, nunca um
    job em execução."""
    if not student_id or not class_id or not subject_id:
        return
    key = _student_key(student_id, class_id, subject_id)
    if key in _student_insights_running:
        _student_insights_rerun.add(key)
        return
    prev = _student_insight_timers.get(key)
    if prev and not prev.done():
        prev.cancel()
    task = asyncio.create_task(
        _student_insight_debounced(student_id, class_id, subject_id, school_id, teacher_id)
    )
    _student_insight_timers[key] = task
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)
    task.add_done_callback(lambda t: (
        _student_insight_timers.pop(key, None)
        if _student_insight_timers.get(key) is t else None
    ))


async def _student_insight_debounced(
    student_id: str,
    class_id: str,
    subject_id: str,
    school_id: Optional[str],
    teacher_id: Optional[str],
) -> None:
    try:
        await asyncio.sleep(_STUDENT_INSIGHTS_DEBOUNCE_SECONDS)
    except asyncio.CancelledError:
        return
    key = _student_key(student_id, class_id, subject_id)
    _student_insights_running.add(key)
    try:
        await asyncio.shield(
            _run_student_insight_job(student_id, class_id, subject_id, school_id, teacher_id)
        )
    except asyncio.CancelledError:
        pass
    except Exception:
        logger.exception("Job de insight do aluno %s falhou", student_id)
    finally:
        _student_insights_running.discard(key)
        if key in _student_insights_rerun:
            _student_insights_rerun.discard(key)
            _schedule_student_insight(student_id, class_id, subject_id, school_id, teacher_id)


async def _upsert_student_insight_row(
    student_id: str, class_id: str, subject_id: str, fields: Dict[str, Any]
) -> None:
    """Upsert em `student_insights`. Diferente de class_insights, a chave única
    não tem NULLs — dá para usar o on_conflict do PostgREST direto."""
    url = (
        f"{SUPABASE_URL}/rest/v1/student_insights"
        f"?on_conflict=student_id,class_id,subject_id"
    )
    headers = _sb_headers()
    headers["Prefer"] = "resolution=merge-duplicates,return=minimal"
    r = await _get_http_client().post(url, headers=headers, json=[fields])
    r.raise_for_status()


async def _run_student_insight_job(
    student_id: str,
    class_id: str,
    subject_id: str,
    school_id: Optional[str] = None,
    teacher_id: Optional[str] = None,
) -> None:
    """Gera a saúde acadêmica de UM aluno a partir dos pareceres fundidos de
    TODAS as suas avaliações finalizadas naquela turma+disciplina."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        return

    reviews = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/question_reviews"
        f"?student_id=eq.{student_id}&class_id=eq.{class_id}&subject_id=eq.{subject_id}"
        f"&finalizado=is.true&select=*"
    )
    if not reviews:
        logger.info("Sem pareceres finalizados para o insight do aluno %s.", student_id)
        return

    school_id = school_id or reviews[0].get("school_id")
    teacher_id = teacher_id or reviews[0].get("teacher_id")

    # Título e data de cada prova — é a data que ordena a evolução.
    app_ids = sorted({str(r.get("exam_application_id")) for r in reviews if r.get("exam_application_id")})
    apps_meta: Dict[str, Dict[str, Any]] = {}
    if app_ids:
        try:
            app_rows = await _sb_get(
                f"{SUPABASE_URL}/rest/v1/exam_applications"
                f"?id=in.({','.join(app_ids)})&select=id,applied_at,exam_templates!inner(title)"
            )
            apps_meta = {
                a["id"]: {
                    "exam_title": (a.get("exam_templates") or {}).get("title") or "Avaliação",
                    "applied_at": a.get("applied_at"),
                }
                for a in app_rows
            }
        except Exception as exc:
            logger.warning("Sem metadados das provas do aluno %s: %s", student_id, exc)

    student_name = None
    class_name = None
    subject_name = None
    try:
        u_rows = await _sb_get(f"{SUPABASE_URL}/rest/v1/users?id=eq.{student_id}&select=name")
        student_name = u_rows[0].get("name") if u_rows else None
        c_rows = await _sb_get(f"{SUPABASE_URL}/rest/v1/classes?id=eq.{class_id}&select=name")
        class_name = c_rows[0].get("name") if c_rows else None
        s_rows = await _sb_get(f"{SUPABASE_URL}/rest/v1/subjects?id=eq.{subject_id}&select=name")
        subject_name = s_rows[0].get("name") if s_rows else None
    except Exception as exc:
        logger.warning("Sem nomes para o insight do aluno %s: %s", student_id, exc)

    base_fields = {
        "school_id": school_id,
        "class_id": class_id,
        "subject_id": subject_id,
        "student_id": student_id,
        "teacher_id": teacher_id,
        "source_reviews_count": len(reviews),
        "source_applications_count": len(app_ids),
        "modelo_ia": INSIGHTS_MODEL,
        "versao_prompt": INSIGHT_PROMPT_VERSION,
        "error_message": None,
    }
    await _upsert_student_insight_row(
        student_id, class_id, subject_id, {**base_fields, "status": "gerando"}
    )

    meta = {
        "student_name": student_name,
        "class_name": class_name,
        "subject_name": subject_name,
    }
    try:
        insight = await asyncio.to_thread(gerar_insight_aluno, meta, reviews, apps_meta, None)
        await _upsert_student_insight_row(
            student_id,
            class_id,
            subject_id,
            {
                **base_fields,
                "status": "pronto",
                "insight_json": insight,
                "gerado_em": _now().isoformat(),
            },
        )
        logger.info("Insight do aluno %s pronto (%d pareceres).", student_id, len(reviews))
    except Exception as exc:
        logger.exception("Falha ao gerar insight do aluno %s", student_id)
        await _upsert_student_insight_row(
            student_id,
            class_id,
            subject_id,
            {**base_fields, "status": "erro", "error_message": str(exc)[:500]},
        )
        return

    # A turma é o conjunto dos seus alunos: com um insight individual novo, o
    # consolidado precisa ser refeito (com debounce, para não repetir por aluno).
    _schedule_consolidado(class_id, subject_id, school_id, teacher_id)


def _schedule_consolidado(
    class_id: str,
    subject_id: str,
    school_id: Optional[str] = None,
    teacher_id: Optional[str] = None,
) -> None:
    key = f"{class_id}|{subject_id}"
    prev = _consolidado_timers.get(key)
    if prev and not prev.done():
        prev.cancel()

    async def _run() -> None:
        try:
            await asyncio.sleep(_CONSOLIDADO_DEBOUNCE_SECONDS)
        except asyncio.CancelledError:
            return
        try:
            await asyncio.shield(
                _regen_class_consolidado(class_id, subject_id, school_id, teacher_id)
            )
        except asyncio.CancelledError:
            pass
        except Exception:
            logger.exception("Falha ao regenerar o consolidado da turma %s", class_id)

    task = asyncio.create_task(_run())
    _consolidado_timers[key] = task
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)
    task.add_done_callback(lambda t: (
        _consolidado_timers.pop(key, None) if _consolidado_timers.get(key) is t else None
    ))


async def _regen_class_consolidado(
    class_id: str,
    subject_id: str,
    school_id: Optional[str] = None,
    teacher_id: Optional[str] = None,
    class_name: Optional[str] = None,
    subject_name: Optional[str] = None,
) -> None:
    """Regenera o insight CONSOLIDADO da turma+disciplina a partir dos insights
    por avaliação com status `pronto` (não relê pareceres — barato)."""
    prontos = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/class_insights"
        f"?class_id=eq.{class_id}&subject_id=eq.{subject_id}"
        f"&scope=eq.avaliacao&status=eq.pronto&exam_application_id=not.is.null"
        f"&select=exam_application_id,insight_json,gerado_em,school_id,teacher_id"
        f"&order=gerado_em.asc"
    )
    if not prontos:
        return

    school_id = school_id or prontos[0].get("school_id")
    teacher_id = teacher_id or prontos[0].get("teacher_id")

    if not class_name or not subject_name:
        try:
            cls_rows = await _sb_get(
                f"{SUPABASE_URL}/rest/v1/classes?id=eq.{class_id}&select=name"
            )
            class_name = class_name or (cls_rows[0].get("name") if cls_rows else None)
            sub_rows = await _sb_get(
                f"{SUPABASE_URL}/rest/v1/subjects?id=eq.{subject_id}&select=name"
            )
            subject_name = subject_name or (sub_rows[0].get("name") if sub_rows else None)
        except Exception:
            pass

    # Títulos das provas para a linha de evolução.
    app_ids = [p["exam_application_id"] for p in prontos]
    titulos: Dict[str, str] = {}
    try:
        app_rows = await _sb_get(
            f"{SUPABASE_URL}/rest/v1/exam_applications"
            f"?id=in.({','.join(app_ids)})&select=id,exam_templates!inner(title)"
        )
        titulos = {
            a["id"]: ((a.get("exam_templates") or {}).get("title") or "Prova") for a in app_rows
        }
    except Exception as exc:
        logger.warning("Sem títulos das provas para o consolidado da turma %s: %s", class_id, exc)

    insights_avaliacoes = [
        {
            "exam_application_id": p["exam_application_id"],
            "exam_title": titulos.get(p["exam_application_id"], "Prova"),
            "gerado_em": p.get("gerado_em"),
            "insight_json": p.get("insight_json") or {},
        }
        for p in prontos
    ]

    # A turma é representada por cada aluno: os insights individuais prontos
    # entram no input do consolidado (ausentes = consolidado ainda só por prova).
    insights_alunos: List[Dict[str, Any]] = []
    try:
        alunos_rows = await _sb_get(
            f"{SUPABASE_URL}/rest/v1/student_insights"
            f"?class_id=eq.{class_id}&subject_id=eq.{subject_id}&status=eq.pronto"
            f"&select=student_id,insight_json"
        )
        nomes: Dict[str, str] = {}
        ids = [a["student_id"] for a in alunos_rows if a.get("student_id")]
        if ids:
            u_rows = await _sb_get(
                f"{SUPABASE_URL}/rest/v1/users?id=in.({','.join(ids)})&select=id,name"
            )
            nomes = {u["id"]: u.get("name") or "Aluno" for u in u_rows}
        insights_alunos = [
            {
                "student_id": a["student_id"],
                "nome": nomes.get(a["student_id"], "Aluno"),
                "insight_json": a.get("insight_json") or {},
            }
            for a in alunos_rows
            if a.get("student_id")
        ]
    except Exception as exc:
        logger.warning("Sem insights individuais para o consolidado da turma %s: %s", class_id, exc)

    base_fields = {
        "school_id": school_id,
        "class_id": class_id,
        "subject_id": subject_id,
        "teacher_id": teacher_id,
        "exam_application_id": None,
        "scope": "turma",
        "parcial": False,
        "source_reviews_count": sum(
            int(((p.get("insight_json") or {}).get("metricas") or {}).get("total_alunos") or 0)
            for p in prontos
        ),
        "source_students_count": 0,
        "modelo_ia": INSIGHTS_MODEL,
        "versao_prompt": INSIGHT_PROMPT_VERSION,
        "error_message": None,
    }
    await _upsert_class_insight_row(class_id, subject_id, None, {**base_fields, "status": "gerando"})

    try:
        consolidado = await asyncio.to_thread(
            gerar_insight_consolidado,
            {"class_name": class_name, "subject_name": subject_name},
            insights_avaliacoes,
            insights_alunos,
        )
        await _upsert_class_insight_row(
            class_id,
            subject_id,
            None,
            {
                **base_fields,
                "status": "pronto",
                "insight_json": consolidado,
                "gerado_em": _now().isoformat(),
            },
        )
        logger.info(
            "Consolidado da turma %s/%s pronto (%d avaliações).",
            class_id, subject_id, len(insights_avaliacoes),
        )
    except Exception as exc:
        logger.exception("Falha ao gerar consolidado da turma %s", class_id)
        await _upsert_class_insight_row(
            class_id,
            subject_id,
            None,
            {**base_fields, "status": "erro", "error_message": str(exc)[:500]},
        )


class EssayCorrectRequest(BaseModel):
    teacher_id: str


class EssayPatchRequest(BaseModel):
    final_score: float
    teacher_feedback: Optional[str] = None


# ── Geração de PDFs para impressão (provas físicas com QR) ───────────────────

def _group_print_questions(question_rows: List[Dict[str, Any]]) -> List[PrintQuestion]:
    """Agrupa as linhas de `exam_questions` em questões para impressão.

    Linhas com `item_label` preenchido são itens (a, b, c...) de uma questão
    composta e compartilham o mesmo `number`; são agrupadas em um único
    `PrintQuestion` com `items` e `statement` = `group_context`. Linhas sem
    `item_label` são questões simples (comportamento legado, intacto).
    `question_rows` já vem ordenado por `number` e depois `item_label`."""
    from collections import OrderedDict

    grouped: "OrderedDict[int, Dict[str, Any]]" = OrderedDict()
    for q in question_rows:
        number = int(q["number"])
        bucket = grouped.setdefault(number, {"simple": None, "items": [], "group_context": "", "image_url": None})
        if (q.get("item_label") or "").strip():
            bucket["items"].append(q)
            if q.get("group_context") and not bucket["group_context"]:
                bucket["group_context"] = q["group_context"]
            # Itens de uma composta compartilham a mesma imagem do contexto.
            if q.get("image_url") and not bucket["image_url"]:
                bucket["image_url"] = q["image_url"]
        else:
            bucket["simple"] = q

    questions: List[PrintQuestion] = []
    for number, bucket in grouped.items():
        if bucket["items"]:
            items = [
                PrintItem(
                    label=(it.get("item_label") or "").strip(),
                    statement=it.get("statement") or "",
                    answer_key=it.get("answer_key"),
                    points=float(it.get("points") or 0),
                    answer_space_lines=it.get("answer_space_lines"),
                )
                for it in bucket["items"]
            ]
            questions.append(PrintQuestion(
                number=number,
                statement=bucket["group_context"] or "",
                answer_key=None,
                points=sum(it.points for it in items),
                items=items,
                image_url=bucket["image_url"],
            ))
        elif bucket["simple"] is not None:
            q = bucket["simple"]
            questions.append(PrintQuestion(
                number=number,
                statement=q.get("statement") or "",
                answer_key=q.get("answer_key"),
                points=float(q.get("points") or 0),
                image_url=q.get("image_url"),
                answer_space_lines=q.get("answer_space_lines"),
            ))
    return questions


async def _download_public_image(url: str) -> Optional[bytes]:
    """Baixa uma imagem pública do Storage. Só aceita URLs http(s) de hosts
    Supabase (proteção SSRF). Retorna None em qualquer falha (prova sai sem a imagem)."""
    import urllib.parse
    try:
        parsed = urllib.parse.urlparse(url)
    except Exception:
        return None
    if parsed.scheme not in ("http", "https"):
        return None
    host = (parsed.hostname or "").lower()
    allowed = any(host == d or host.endswith("." + d) for d in ("supabase.co", "supabase.in", "supabase.net"))
    if not allowed and not (SUPABASE_URL and url.startswith(SUPABASE_URL)):
        logger.warning("Imagem de enunciado de host não autorizado ignorada: %s", host)
        return None

    # Prefere o caminho AUTENTICADO do Storage (service key) — funciona para
    # buckets públicos E privados. Converte .../object/public/<x> → .../object/<x>.
    marker = "/storage/v1/object/public/"
    fetch_url, headers = url, {}
    if marker in url:
        fetch_url = url.replace(marker, "/storage/v1/object/", 1)
        headers = _sb_headers()
    try:
        r = await _get_http_client().get(fetch_url, headers=headers, follow_redirects=True)
        r.raise_for_status()
        return r.content
    except Exception as exc:
        logger.warning("Falha ao baixar imagem do enunciado %s: %s", fetch_url, exc)
        # Fallback: tenta a URL pública original, sem headers.
        if fetch_url != url:
            try:
                r = await _get_http_client().get(url, follow_redirects=True)
                r.raise_for_status()
                return r.content
            except Exception as exc2:
                logger.warning("Fallback público também falhou (%s): %s", url, exc2)
        return None


async def _fetch_print_images(questions: List[PrintQuestion]) -> None:
    """Preenche `image_bytes` de cada questão (baixa uma vez por URL)."""
    cache: Dict[str, Optional[bytes]] = {}
    for q in questions:
        if not q.image_url:
            continue
        if q.image_url not in cache:
            cache[q.image_url] = await _download_public_image(q.image_url)
        q.image_bytes = cache[q.image_url]


@app.post("/exam-applications/{application_id}/generate-pdfs")
@limiter.limit("5/minute")
async def generate_print_pdfs(
    request: Request,
    application_id: str,
    auth: AuthInfo = Depends(verify_auth),
):
    """Gera um ÚNICO PDF com as provas de impressão de todos os alunos desta aplicação.

    Cada aluno ocupa suas próprias páginas (capa + eventuais páginas extras por
    overflow), todas com QR code `{s: student_id, a: application_id}`. A prova é
    respondida na própria folha: MC com marcador para preencher e discursivas com
    um quadro de resposta; não há folhas de resposta anexas.
    """
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )

    # 1. Aplicação + template + classe + escola
    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}"
        f"&select=id,applied_by_teacher_id,"
        f"exam_templates!inner(id,title,class_id,classes!inner(name,schools(name)))"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    app_row = app_rows[0]

    if auth.user_id and app_row.get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )

    template = app_row.get("exam_templates") or {}
    klass = template.get("classes") or {}
    school = klass.get("schools") or {}
    template_id = template.get("id")
    if not template_id:
        raise HTTPException(status_code=500, detail="Template da aplicação inválido.")

    # 2. Questões do template (inclui itens a/b/c de questões compostas)
    question_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_questions"
        f"?exam_template_id=eq.{template_id}"
        f"&select=number,statement,answer_key,points,item_label,group_context,image_url,answer_space_lines"
        f"&order=number.asc,item_label.asc"
    )
    if not question_rows:
        raise HTTPException(
            status_code=400,
            detail="A prova não tem questões cadastradas.",
        )

    questions = _group_print_questions(question_rows)
    # Baixa as imagens dos enunciados para embuti-las no PDF impresso.
    await _fetch_print_images(questions)

    # 3. Alunos via exam_instances
    instance_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_instances"
        f"?exam_application_id=eq.{application_id}"
        f"&select=student_id,users!exam_instances_student_id_fkey(name)"
    )
    if not instance_rows:
        raise HTTPException(
            status_code=400,
            detail="Nenhum aluno foi associado a esta aplicação ainda.",
        )

    students = [
        PrintStudent(
            student_id=inst["student_id"],
            name=(inst.get("users") or {}).get("name") or "Aluno",
        )
        for inst in instance_rows
    ]
    # Ordenação alfabética para impressão previsível
    students.sort(key=lambda s: s.name.lower())

    exam = PrintExam(
        application_id=application_id,
        school_name=school.get("name") or "Escola",
        class_name=klass.get("name") or "",
        exam_title=template.get("title") or "Prova",
        questions=questions,
    )

    try:
        pdf_bytes = build_application_pdf(exam, students)
    except Exception as exc:
        logger.exception("Falha ao gerar PDF para impressão (application %s)", application_id)
        raise HTTPException(
            status_code=500,
            detail="Erro ao gerar o PDF. Tente novamente.",
        ) from exc

    filename = f"provas_{application_id[:8]}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/exam-applications/{application_id}/generate-gabarito-pdf")
@limiter.limit("5/minute")
async def generate_gabarito_pdf(
    request: Request,
    application_id: str,
    auth: AuthInfo = Depends(verify_auth),
):
    """Gera a CÓPIA DO PROFESSOR (gabarito em branco) desta prova: o mesmo layout
    da prova do aluno, mas com cabeçalho "GABARITO", SEM QR e sem nome de aluno.
    O professor imprime, resolve à mão e sobe em /upload-gabarito para a IA ler e
    gravar o gabarito oficial. Não exige que o gabarito já esteja preenchido."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )

    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}"
        f"&select=id,applied_by_teacher_id,"
        f"exam_templates!inner(id,title,class_id,classes!inner(name,schools(name)))"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    app_row = app_rows[0]

    if auth.user_id and app_row.get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )

    template = app_row.get("exam_templates") or {}
    klass = template.get("classes") or {}
    school = klass.get("schools") or {}
    template_id = template.get("id")
    if not template_id:
        raise HTTPException(status_code=500, detail="Template da aplicação inválido.")

    question_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_questions"
        f"?exam_template_id=eq.{template_id}"
        f"&select=number,statement,answer_key,points,item_label,group_context,image_url,answer_space_lines"
        f"&order=number.asc,item_label.asc"
    )
    if not question_rows:
        raise HTTPException(
            status_code=400,
            detail="A prova não tem questões cadastradas.",
        )

    questions = _group_print_questions(question_rows)
    await _fetch_print_images(questions)

    exam = PrintExam(
        application_id=application_id,
        school_name=school.get("name") or "Escola",
        class_name=klass.get("name") or "",
        exam_title=template.get("title") or "Prova",
        questions=questions,
    )
    synthetic = [PrintStudent(student_id="gabarito", name="GABARITO")]

    try:
        pdf_bytes = build_application_pdf(exam, synthetic, is_gabarito=True)
    except Exception as exc:
        logger.exception("Falha ao gerar PDF de gabarito (application %s)", application_id)
        raise HTTPException(
            status_code=500,
            detail="Erro ao gerar o PDF. Tente novamente.",
        ) from exc

    filename = f"gabarito_{application_id[:8]}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _mc_letters_from_read(read: str, valid: set) -> List[str]:
    """Extrai as letras de alternativa (a–e/f) presentes na leitura da IA,
    mantendo só as válidas (as que existem nas opções) e em ordem alfabética.
    A IA devolve normalmente uma letra; pode devolver 'a,c' em multi-resposta."""
    seen: List[str] = []
    for ch in (read or "").lower():
        if ch in valid and ch not in seen:
            seen.append(ch)
    return sorted(seen)


@app.post("/exam-applications/{application_id}/upload-gabarito")
@limiter.limit("4/minute")
async def upload_gabarito(
    request: Request,
    application_id: str,
    file: UploadFile = File(...),
    auth: AuthInfo = Depends(verify_auth),
):
    """Recebe o PDF do gabarito PREENCHIDO À MÃO pelo professor (cópia gerada em
    /generate-gabarito-pdf, sem QR), lê com IA as respostas (letras das MC +
    resolução das discursivas) e GRAVA no `answer_key` de cada questão do template
    — o gabarito oficial usado na correção. Devolve um resumo por questão."""
    from pipeline.corrector import _parse_mc_answer_key, _is_mc_question, _estimate_precision

    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )

    filename = (file.filename or "").lower()
    if not filename.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Apenas arquivos PDF são suportados.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Arquivo vazio.")
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(
            status_code=400,
            detail="Arquivo muito grande. Máximo permitido: 20 MB.",
        )

    # 1. Aplicação + template (checa dono)
    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}"
        f"&select=id,applied_by_teacher_id,exam_templates!inner(id)"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    app_row = app_rows[0]
    if auth.user_id and app_row.get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )
    template_id = (app_row.get("exam_templates") or {}).get("id")
    if not template_id:
        raise HTTPException(status_code=500, detail="Template da aplicação inválido.")

    # 1b. Guarda o PDF original do gabarito (documento do professor) para o
    # professor conferir, lado a lado, contra a leitura/interpretação da IA na
    # janela unificada de gabarito. Caminho determinístico por template.
    # Falha de storage não impede a leitura do gabarito (objetivo principal).
    try:
        await _sb_storage_upload(
            SCANNED_EXAMS_BUCKET,
            f"gabaritos/{template_id}.pdf",
            content,
            "application/pdf",
        )
    except Exception as exc:
        logger.warning("Não foi possível guardar o PDF original do gabarito: %s", exc)

    # 2. Questões do template (com id para gravar)
    question_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_questions"
        f"?exam_template_id=eq.{template_id}"
        f"&select=id,number,statement,answer_key,item_label,group_context"
        f"&order=number.asc,item_label.asc"
    )
    if not question_rows:
        raise HTTPException(
            status_code=400,
            detail="A prova não tem questões cadastradas.",
        )

    def _id_display(q: Dict[str, Any]) -> str:
        label = (q.get("item_label") or "").strip()
        return f"{q['number']}{label}" if label else str(q["number"])

    # 3. Lista compacta para a IA (id_display + tipo + enunciado/contexto)
    lista: List[Dict[str, Any]] = []
    for q in question_rows:
        is_mc = _is_mc_question(q.get("answer_key"))
        enunciado = ((q.get("group_context") or "") + "\n" + (q.get("statement") or "")).strip()
        lista.append(
            {
                "id": _id_display(q),
                "tipo": "multiple_choice" if is_mc else "essay",
                "enunciado": enunciado[:500],
            }
        )

    # 4. Leitura por IA (mesmo pipeline do /extract-answer-key)
    leituras = await _extract_answer_key_from_pdf(content, lista)
    leitura_by_id = {r["id"]: (r.get("gabarito") or "") for r in leituras}

    # 5. Por questão: monta novo answer_key e grava (PATCH) por id
    summary: List[Dict[str, Any]] = []
    saved_count = 0
    skipped_count = 0
    for q in question_rows:
        rid = _id_display(q)
        old_key = q.get("answer_key") or ""
        read = (leitura_by_id.get(rid) or "").strip()
        is_mc = _is_mc_question(old_key)
        tipo_label = "multipla_escolha" if is_mc else "discursiva"
        new_key: Optional[str] = None
        confidence = 0.0
        read_display = ""

        if is_mc:
            correta_old, options = _parse_mc_answer_key(old_key)
            valid = {l for (l, _t) in options} or {"a", "b", "c", "d", "e"}
            multi = "," in (correta_old or "")
            letras = _mc_letters_from_read(read, valid)
            if letras:
                correta_new = ",".join(letras) if multi else letras[0]
                # Preserva as linhas de opção ORIGINAIS, trocando só a 1ª (CORRETA:).
                lines = old_key.split("\n")
                rest = lines[1:] if (lines and lines[0].strip().upper().startswith("CORRETA:")) else lines
                new_key = "CORRETA:" + correta_new
                if rest:
                    new_key += "\n" + "\n".join(rest)
                confidence = 0.95
                read_display = correta_new
        else:
            if read:
                new_key = read
                confidence = _estimate_precision(read)
                read_display = read

        saved = False
        if new_key is not None and new_key != old_key:
            try:
                await _sb_patch(
                    f"{SUPABASE_URL}/rest/v1/exam_questions?id=eq.{q['id']}",
                    {"answer_key": new_key},
                )
                saved = True
                saved_count += 1
            except Exception as exc:
                logger.error("Falha ao gravar answer_key da questão %s: %s", q.get("id"), exc)
                skipped_count += 1
        else:
            skipped_count += 1

        summary.append(
            {
                "id": rid,
                "number": q.get("number"),
                "item_label": (q.get("item_label") or None),
                "tipo": tipo_label,
                "read": read_display,
                "saved": saved,
                "confidence": round(confidence, 2),
                "low_confidence": (confidence < 0.75) or (read_display == ""),
            }
        )

    return {
        "application_id": application_id,
        "template_id": template_id,
        "summary": summary,
        "saved_count": saved_count,
        "skipped_count": skipped_count,
    }


@app.get("/exam-applications/{application_id}/gabarito-review")
@limiter.limit("20/minute")
async def gabarito_review(
    request: Request,
    application_id: str,
    auth: AuthInfo = Depends(verify_auth),
):
    """Dados da janela unificada de gabarito: o DOCUMENTO ORIGINAL do professor
    (URL assinada do PDF enviado em /upload-gabarito) + a LEITURA (answer_key
    gravado) e a INTERPRETAÇÃO da IA por questão, para o professor conferir lado a
    lado se a IA leu/entendeu a resolução. Só o professor dono acessa."""
    from pipeline.corrector import _is_mc_question, interpretar_gabarito

    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )

    # Aplicação + template (checa dono) — mesmo padrão do upload_gabarito.
    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}"
        f"&select=id,applied_by_teacher_id,exam_templates!inner(id)"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    app_row = app_rows[0]
    if auth.user_id and app_row.get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )
    template_id = (app_row.get("exam_templates") or {}).get("id")
    if not template_id:
        raise HTTPException(status_code=500, detail="Template da aplicação inválido.")

    question_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_questions"
        f"?exam_template_id=eq.{template_id}"
        f"&select=id,number,statement,answer_key,answer_key_image_url,item_label,group_context,points"
        f"&order=number.asc,item_label.asc"
    )

    def _id_display(q: Dict[str, Any]) -> str:
        label = (q.get("item_label") or "").strip()
        return f"{q['number']}{label}" if label else str(q["number"])

    questions: List[Dict[str, Any]] = []
    discursivas_para_ia: List[Dict[str, Any]] = []
    for q in question_rows:
        is_mc = _is_mc_question(q.get("answer_key"))
        enunciado_full = ((q.get("group_context") or "") + "\n" + (q.get("statement") or "")).strip()
        rid = _id_display(q)
        questions.append(
            {
                "id": q["id"],
                "id_display": rid,
                "number": q.get("number"),
                "item_label": (q.get("item_label") or None),
                "tipo": "multipla_escolha" if is_mc else "discursiva",
                "enunciado": q.get("statement") or "",
                "answer_key": q.get("answer_key") or "",
                "answer_key_image_url": q.get("answer_key_image_url") or None,
                "interpretacao": None,
            }
        )
        if not is_mc and (q.get("answer_key") or q.get("answer_key_image_url")):
            discursivas_para_ia.append(
                {
                    "id": rid,
                    "enunciado": enunciado_full[:1500],
                    "gabarito": q.get("answer_key") or "",
                    "gabarito_imagem": q.get("answer_key_image_url") or None,
                }
            )

    # Interpretação da IA (batched) — roda fora do event loop.
    interpret: Dict[str, Any] = {}
    if discursivas_para_ia:
        interpret = await asyncio.to_thread(interpretar_gabarito, discursivas_para_ia)
    for item in questions:
        if item["tipo"] == "discursiva":
            item["interpretacao"] = interpret.get(item["id_display"])

    original_document_url = await _sb_storage_sign(
        SCANNED_EXAMS_BUCKET, f"gabaritos/{template_id}.pdf"
    )

    return {
        "application_id": application_id,
        "template_id": template_id,
        "original_document_url": original_document_url,
        "questions": questions,
    }


@app.get("/exam-applications/{application_id}/scan-review")
@limiter.limit("20/minute")
async def scan_review(
    request: Request,
    application_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Dados da janela de conferência das PROVAS DOS ALUNOS: para cada aluno
    identificado nesta aplicação, a URL assinada do sub-PDF escaneado + a LEITURA
    da IA por questão (marcação detectada nas objetivas; transcrição/OCR nas
    discursivas), para o professor conferir lado a lado se a IA leu o que o aluno
    realmente escreveu. As correções rodam em background, então o lado da IA pode
    vir vazio ("IA ainda lendo…") logo após o upload. Só o professor dono acessa."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )

    # Aplicação (checa dono) — mesmo padrão do gabarito_review.
    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}&select=id,applied_by_teacher_id"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    if auth.user_id and app_rows[0].get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )

    # Submissions desta aplicação (banco local) — filtra pelo payload_json
    # (mesmo padrão de delete_exam_application).
    stmt = select(SubmissionDB).where(
        SubmissionDB.payload_json.like(f"%{application_id}%")
    )
    res = await db.execute(stmt)

    # Dedup defensivo: mantém UMA submission por aluno (a mais recente), caso já
    # existam duplicatas no banco de um reenvio anterior.
    by_student: Dict[str, Any] = {}
    for row in res.scalars().all():
        try:
            payload = json.loads(row.payload_json)
        except (ValueError, TypeError):
            continue
        if payload.get("exam_application_id") != application_id:
            continue
        if auth.user_id and payload.get("id_professor") != auth.user_id:
            continue

        # URL assinada do sub-PDF escaneado do aluno.
        scan_url = None
        scan_path = payload.get("scan_storage_path") or ""
        if "/" in scan_path:
            bucket, _, obj = scan_path.partition("/")
            scan_url = await _sb_storage_sign(bucket, obj)

        # Questões: usa o result da IA se houver; senão, a estrutura do template.
        result = None
        if row.result_json:
            try:
                result = json.loads(row.result_json)
            except (ValueError, TypeError):
                result = None

        questoes_out: List[Dict[str, Any]] = []
        if result and result.get("questoes"):
            questoes_out = [_flatten_question_for_review(q) for q in result["questoes"]]
        else:
            # Ainda corrigindo (sem result_json): estrutura do template do payload,
            # para o lado direito já alinhar com o PDF e mostrar "IA ainda lendo…".
            for q in (payload.get("questoes") or []):
                questoes_out.append({
                    "id_questao": q.get("id_questao"),
                    "numero": q.get("numero"),
                    "item_label": q.get("item_label"),
                    "tipo_questao": q.get("tipo_questao"),
                    "enunciado": q.get("enunciado") or "",
                    "group_context": q.get("group_context"),
                    "gabarito": q.get("gabarito"),
                    "gabarito_imagem": q.get("answer_key_image_url"),
                    "transcricao": None,
                    "letras_detectadas": None,
                    "precisao_leitura": None,
                    "confianca": None,
                    "nota_ia": None,
                    "valor_maximo": q.get("valor_maximo"),
                    "ajustada": False,
                    "nota_final": None,
                    "editado_por_professor": False,
                    "needs_human_review": False,
                })

        sid = payload.get("id_aluno")
        student_entry = {
            "submission_id": row.submission_id,
            "student_id": sid,
            "student_name": payload.get("nome_aluno") or "Aluno",
            "status": row.status,
            "error_message": row.error_message,
            "scan_url": scan_url,
            "questoes": questoes_out,
        }
        prev = by_student.get(sid)
        if prev is None or (row.updated_at and (prev[0] is None or row.updated_at >= prev[0])):
            by_student[sid] = (row.updated_at, student_entry)

    students = [entry for _, entry in by_student.values()]
    students.sort(key=lambda s: (s["student_name"] or "").lower())
    return {"application_id": application_id, "students": students}


@app.post("/exam-applications/{application_id}/seguir-para-correcao")
@limiter.limit("10/minute")
async def seguir_para_correcao(
    request: Request,
    application_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Libera para CORREÇÃO MANUAL os alunos JÁ INTERPRETADOS desta aplicação:
    materializa as questões com a leitura conferida (objetivas ganham auto-nota
    determinística; discursivas ficam sem nota) e move para
    `em_revisao_professor`. NENHUMA nota é dada por IA — o professor corrige
    questão a questão dando nota + parecer. Só o professor dono."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )
    application_id = _require_uuid(application_id, "application_id")

    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}&select=id,applied_by_teacher_id"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    if auth.user_id and app_rows[0].get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )

    stmt = select(SubmissionDB).where(
        SubmissionDB.payload_json.like(f"%{application_id}%")
    )
    res = await db.execute(stmt)

    prepared = 0
    skipped = 0
    fresh_gabaritos: Optional[Dict[str, Dict[str, Any]]] = None
    seen_students: set = set()  # dedup defensivo: 1 correção por aluno
    prepared_ids: List[str] = []  # alunos que ganharão o parecer da IA
    for row in res.scalars().all():
        try:
            payload = json.loads(row.payload_json)
        except (ValueError, TypeError):
            continue
        if payload.get("exam_application_id") != application_id:
            continue
        if auth.user_id and payload.get("id_professor") != auth.user_id:
            continue
        if row.status != SubmissionStatus.INTERPRETADA.value:
            skipped += 1
            continue
        sid_aluno = payload.get("id_aluno")
        if sid_aluno in seen_students:
            skipped += 1
            continue
        seen_students.add(sid_aluno)

        try:
            interpretacao = json.loads(row.result_json) if row.result_json else None
            if not interpretacao or not interpretacao.get("questoes"):
                raise ValueError("Submissão sem leitura para preparar a correção.")
            # O template é o mesmo para todos os alunos: busca o gabarito ATUAL
            # uma única vez e reusa nas demais submissões.
            if fresh_gabaritos is None:
                fresh_gabaritos = await _fetch_current_gabaritos(
                    [q.get("id_questao") for q in interpretacao["questoes"]]
                )
            result = await preparar_correcao_manual(payload, interpretacao, fresh_gabaritos)
            row.result_json = json.dumps(result, ensure_ascii=False)
            row.status = SubmissionStatus.EM_REVISAO_PROFESSOR.value
            row.error_message = None
            row.updated_at = _now()
            prepared += 1
            prepared_ids.append(row.submission_id)
        except Exception as exc:
            logger.exception(
                "Falha ao preparar correção manual da submission %s", row.submission_id
            )
            row.status = SubmissionStatus.ERRO.value
            row.error_message = "Falha ao preparar a correção manual. Tente reprocessar."
            row.updated_at = _now()
            skipped += 1

    await db.commit()

    # A análise da IA sobre a resolução roda em background: quando o professor
    # abrir a esteira, a sugestão por questão já está lá (ou "gerando").
    for sid in prepared_ids:
        _dispatch_bg(_run_parecer_ia_job(sid))

    # `queued` mantido por compatibilidade com o frontend atual.
    return {
        "application_id": application_id,
        "prepared": prepared,
        "skipped": skipped,
        "queued": prepared,
    }


@app.get("/exam-applications/{application_id}/correcao")
@limiter.limit("20/minute")
async def correcao_workspace(
    request: Request,
    application_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Matriz alunos × questões para o WORKSPACE de correção manual: as questões
    do template (com o gabarito ATUAL do Supabase) + para cada aluno o PDF
    assinado, o status e as respostas por questão (leitura conferida + nota +
    parecer já salvos). Suporta os dois modos do workspace: por aluno e por
    questão. Só o professor dono acessa."""
    from pipeline.corrector import _is_mc_question

    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )
    application_id = _require_uuid(application_id, "application_id")

    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}"
        f"&select=id,applied_by_teacher_id,exam_templates!inner(id,title,class_id,subject_id)"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    app_row = app_rows[0]
    if auth.user_id and app_row.get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )
    template = app_row.get("exam_templates") or {}
    template_id = template.get("id")

    # Questões ATUAIS do template (gabarito mais recente para exibição).
    question_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_questions"
        f"?exam_template_id=eq.{template_id}"
        f"&select=id,number,statement,answer_key,answer_key_image_url,points,image_url,item_label,group_context"
        f"&order=number.asc,item_label.asc"
    )
    questions = [
        {
            "exam_question_id": q["id"],
            "numero": int(q["number"]),
            "item_label": (q.get("item_label") or "").strip() or None,
            "group_context": q.get("group_context") or None,
            "enunciado": q.get("statement") or "",
            "enunciado_imagens": [q["image_url"]] if q.get("image_url") else [],
            "gabarito": q.get("answer_key") or None,
            "gabarito_imagem": q.get("answer_key_image_url") or None,
            "valor_maximo": float(q.get("points") or 0),
            "tipo_questao": "multipla_escolha" if _is_mc_question(q.get("answer_key")) else "discursiva",
        }
        for q in question_rows
    ]

    # Submissions locais desta aplicação (mesmo padrão do scan_review).
    stmt = select(SubmissionDB).where(
        SubmissionDB.payload_json.like(f"%{application_id}%")
    )
    res = await db.execute(stmt)

    by_student: Dict[str, Any] = {}
    for row in res.scalars().all():
        try:
            payload = json.loads(row.payload_json)
        except (ValueError, TypeError):
            continue
        if payload.get("exam_application_id") != application_id:
            continue
        if auth.user_id and payload.get("id_professor") != auth.user_id:
            continue

        scan_url = None
        scan_path = payload.get("scan_storage_path") or ""
        if "/" in scan_path:
            bucket, _, obj = scan_path.partition("/")
            scan_url = await _sb_storage_sign(bucket, obj)

        respostas: Dict[str, Any] = {}
        questoes_data: List[Dict[str, Any]] = []
        parecer_ia_status = None
        if row.result_json:
            try:
                parsed = json.loads(row.result_json) or {}
                questoes_data = parsed.get("questoes") or []
                parecer_ia_status = parsed.get("parecer_ia_status")
            except (ValueError, TypeError):
                questoes_data = []
        for q in questoes_data:
            ia = q.get("ia") or {}
            final = q.get("final") or {}
            respostas[str(q.get("id_questao"))] = {
                "transcricao": ia.get("transcricao"),
                "letras_detectadas": ia.get("letras_detectadas"),
                "precisao_leitura": ia.get("precisao_leitura"),
                "nota_final": final.get("nota_final"),
                "parecer": final.get("parecer") or final.get("feedback_professor"),
                "ajustada": final.get("ajustada", False),
                "needs_human_review": q.get("needs_human_review", False),
                # Sugestão da IA sobre a resolução (read-only na esteira).
                "parecer_ia": q.get("parecer_ia") or None,
            }

        pendencias = _validar_completude(questoes_data) if questoes_data else []
        total_q = len(questoes_data)
        student_entry = {
            "submission_id": row.submission_id,
            "student_id": payload.get("id_aluno"),
            "student_name": payload.get("nome_aluno") or "Aluno",
            "status": row.status,
            "error_message": row.error_message,
            "scan_url": scan_url,
            "finalizada": row.status == SubmissionStatus.FINALIZADA.value,
            "progresso": {"corrigidas": total_q - len(pendencias), "total": total_q},
            "respostas": respostas,
            "parecer_ia_status": parecer_ia_status,
        }
        sid = payload.get("id_aluno")
        prev = by_student.get(sid)
        if prev is None or (row.updated_at and (prev[0] is None or row.updated_at >= prev[0])):
            by_student[sid] = (row.updated_at, student_entry)

    students = [entry for _, entry in by_student.values()]
    students.sort(key=lambda s: (s["student_name"] or "").lower())

    return {
        "application_id": application_id,
        "exam_title": template.get("title") or "Prova",
        "class_id": template.get("class_id"),
        "subject_id": template.get("subject_id"),
        "questions": questions,
        "students": students,
    }


@app.post("/exam-applications/{application_id}/insights/regenerate")
@limiter.limit("6/minute")
async def regenerate_application_insights(
    request: Request,
    application_id: str,
    auth: AuthInfo = Depends(verify_auth),
):
    """Regenera manualmente os insights desta avaliação (e o consolidado da
    turma na sequência). Fallback do trigger automático do finalize."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )
    application_id = _require_uuid(application_id, "application_id")
    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}&select=id,applied_by_teacher_id"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    if auth.user_id and app_rows[0].get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )

    _dispatch_bg(_run_insights_job(application_id, force=True))
    return {"application_id": application_id, "status": "gerando"}


class ClassInsightsRegenRequest(BaseModel):
    subject_id: str


@app.post("/classes/{class_id}/insights/regenerate")
@limiter.limit("6/minute")
async def regenerate_class_insights(
    request: Request,
    class_id: str,
    body: ClassInsightsRegenRequest,
    auth: AuthInfo = Depends(verify_auth),
):
    """Regenera manualmente o CONSOLIDADO da turma+disciplina a partir dos
    insights por avaliação já prontos. Exige que o professor lecione ESTA
    disciplina nesta turma (não basta ser professor da turma)."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )
    class_id = _require_uuid(class_id, "class_id")
    subject_id = _require_uuid(body.subject_id, "subject_id")
    if auth.user_id:
        assignments = await _sb_get(
            f"{SUPABASE_URL}/rest/v1/teacher_assignments"
            f"?teacher_id=eq.{auth.user_id}&class_id=eq.{class_id}"
            f"&subject_id=eq.{subject_id}&select=id"
        )
        if not assignments:
            raise HTTPException(
                status_code=403,
                detail="Você não leciona esta disciplina nesta turma.",
            )

    _dispatch_bg(_regen_class_consolidado(class_id, subject_id))
    return {"class_id": class_id, "subject_id": subject_id, "status": "gerando"}


class StudentInsightsRegenRequest(BaseModel):
    class_id: str
    subject_id: str


@app.post("/students/{student_id}/insights/regenerate")
@limiter.limit("6/minute")
async def regenerate_student_insights(
    request: Request,
    student_id: str,
    body: StudentInsightsRegenRequest,
    auth: AuthInfo = Depends(verify_auth),
):
    """Regenera manualmente a saúde acadêmica de um aluno numa turma+disciplina.
    Exige que o professor lecione ESTA disciplina nesta turma."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )
    student_id = _require_uuid(student_id, "student_id")
    class_id = _require_uuid(body.class_id, "class_id")
    subject_id = _require_uuid(body.subject_id, "subject_id")
    if auth.user_id:
        assignments = await _sb_get(
            f"{SUPABASE_URL}/rest/v1/teacher_assignments"
            f"?teacher_id=eq.{auth.user_id}&class_id=eq.{class_id}"
            f"&subject_id=eq.{subject_id}&select=id"
        )
        if not assignments:
            raise HTTPException(
                status_code=403,
                detail="Você não leciona esta disciplina nesta turma.",
            )

    _dispatch_bg(_run_student_insight_job(student_id, class_id, subject_id))
    return {"student_id": student_id, "class_id": class_id, "status": "gerando"}


@app.delete("/exam-applications/{application_id}")
async def delete_exam_application(
    application_id: str,
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Apaga uma prova aplicada: a aplicação (cascata: instâncias + notas +
    pareceres + insight da avaliação no Supabase), as submissões/correções no
    banco local e o template da prova caso ele não tenha outras aplicações.
    O insight CONSOLIDADO da turma é regenerado (ou removido) para não ficar
    referenciando uma prova que não existe. Só o professor dono pode apagar."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )
    application_id = _require_uuid(application_id, "application_id")

    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}&select=id,applied_by_teacher_id,exam_template_id,"
        f"exam_templates!inner(class_id,subject_id)"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    app_row = app_rows[0]
    if auth.user_id and app_row.get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )
    template_id = app_row.get("exam_template_id")

    # 1. Apaga as submissões/correções (banco local SQLite) desta aplicação.
    stmt = select(SubmissionDB).where(SubmissionDB.payload_json.like(f"%{application_id}%"))
    result = await db.execute(stmt)
    removed = 0
    for row in result.scalars().all():
        try:
            payload = json.loads(row.payload_json)
        except (ValueError, TypeError):
            continue
        if payload.get("exam_application_id") == application_id:
            await db.delete(row)
            removed += 1
    if removed:
        await db.commit()

    # 2. Apaga a aplicação (cascata: exam_instances + notas no Supabase).
    await _sb_delete(f"{SUPABASE_URL}/rest/v1/exam_applications?id=eq.{application_id}")

    # 3. Apaga o template se não sobrar nenhuma aplicação dele (cascata: questões).
    if template_id:
        others = await _sb_get(
            f"{SUPABASE_URL}/rest/v1/exam_applications"
            f"?exam_template_id=eq.{template_id}&select=id"
        )
        if not others:
            await _sb_delete(f"{SUPABASE_URL}/rest/v1/exam_templates?id=eq.{template_id}")

    # 4. Consolidado da turma: regenera sem esta prova; se não sobrou nenhum
    #    insight de avaliação, remove a linha consolidada (evita dado stale).
    tpl_meta = app_row.get("exam_templates") or {}
    class_id = tpl_meta.get("class_id")
    subject_id = tpl_meta.get("subject_id")
    if class_id and subject_id:
        try:
            restantes = await _sb_get(
                f"{SUPABASE_URL}/rest/v1/class_insights"
                f"?class_id=eq.{class_id}&subject_id=eq.{subject_id}"
                f"&scope=eq.avaliacao&status=eq.pronto&select=id"
            )
            if restantes:
                _dispatch_bg(_regen_class_consolidado(class_id, subject_id))
            else:
                await _sb_delete(
                    f"{SUPABASE_URL}/rest/v1/class_insights"
                    f"?class_id=eq.{class_id}&subject_id=eq.{subject_id}&scope=eq.turma"
                )
        except Exception as exc:
            logger.warning("Não foi possível atualizar o consolidado após deleção: %s", exc)

    return {"application_id": application_id, "deleted": True, "submissions_removed": removed}


# ── Upload de PDF escaneado em lote (split por QR) ───────────────────────────

SCANNED_EXAMS_BUCKET = "scanned-exams"
_MAX_SCAN_PDF_BYTES = 80 * 1024 * 1024  # 80 MB cobre uma turma grande digitalizada


@app.post("/scan-submissions/batch")
@limiter.limit("4/minute")
async def upload_scan_batch(
    request: Request,
    application_id: str = Query(...),
    file: UploadFile = File(...),
    auth: AuthInfo = Depends(verify_auth),
    db: AsyncSession = Depends(get_db),
):
    """Recebe um único PDF escaneado contendo várias provas de uma aplicação,
    separa por QR e enfileira a correção de cada aluno identificado."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.",
        )

    filename = (file.filename or "").lower()
    if not filename.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Apenas arquivos PDF são aceitos.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Arquivo vazio.")
    if len(content) > _MAX_SCAN_PDF_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"Arquivo muito grande. Máximo: {_MAX_SCAN_PDF_BYTES // (1024 * 1024)} MB.",
        )

    # 1. Aplicação + checagem de propriedade
    app_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_applications"
        f"?id=eq.{application_id}"
        f"&select=id,applied_by_teacher_id,"
        f"exam_templates!inner(id,title,class_id,subject_id,subjects(external_id),"
        f"classes!inner(name,school_id,schools(name)))"
    )
    if not app_rows:
        raise HTTPException(status_code=404, detail="Aplicação não encontrada.")
    app_row = app_rows[0]

    if auth.user_id and app_row.get("applied_by_teacher_id") != auth.user_id:
        raise HTTPException(
            status_code=403,
            detail="Você não é o professor desta aplicação.",
        )

    template = app_row.get("exam_templates") or {}
    klass = template.get("classes") or {}
    school = klass.get("schools") or {}
    template_id = template.get("id")
    subject_external_id = ((template.get("subjects") or {}).get("external_id")) or 0

    # 1b. Questões do template (mesmas para todos os alunos da aplicação).
    #     Inclui itens a/b/c de questões compostas — cada item é uma linha
    #     própria (id, item_label, group_context) e é corrigido por si.
    question_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_questions"
        f"?exam_template_id=eq.{template_id}"
        f"&select=id,number,statement,answer_key,answer_key_image_url,points,image_url,item_label,group_context"
        f"&order=number.asc,item_label.asc"
    )
    if not question_rows:
        raise HTTPException(
            status_code=400,
            detail="A prova não tem questões cadastradas.",
        )

    def _is_mc(answer_key: Optional[str]) -> bool:
        if not answer_key:
            return False
        return answer_key.split("\n", 1)[0].strip().upper().startswith("CORRETA:")

    def _key_complete(answer_key: Optional[str]) -> bool:
        """Gabarito da questão está preenchido? MC exige a letra correta após
        `CORRETA:` (ignora vírgula sentinela do checkbox); discursiva exige texto.
        O professor pode ter deixado o gabarito para depois (criação/impressão sem
        gabarito é permitida; correção não)."""
        ak = (answer_key or "").strip()
        if not ak:
            return False
        if _is_mc(ak):
            first_line = ak.split("\n", 1)[0]
            letters = first_line.split(":", 1)[1].strip()
            return len(letters.replace(",", "").strip()) > 0
        return True

    # Trava: não enfileira correção enquanto o gabarito não estiver completo.
    if not all(_key_complete(q.get("answer_key")) for q in question_rows):
        raise HTTPException(
            status_code=422,
            detail="Gabarito incompleto: preencha as respostas da prova antes de enviar para correção.",
        )

    questoes_template = [
        {
            "id_questao": q["id"],
            "numero": int(q["number"]),
            "item_label": (q.get("item_label") or "").strip() or None,
            "group_context": q.get("group_context") or None,
            "enunciado": q.get("statement") or "",
            "enunciado_imagens": [q["image_url"]] if q.get("image_url") else [],
            "gabarito": q.get("answer_key") or "",
            "answer_key_image_url": q.get("answer_key_image_url") or None,
            "valor_maximo": float(q.get("points") or 0),
            "id_disciplina": int(subject_external_id),
            "tipo_questao": "multipla_escolha" if _is_mc(q.get("answer_key")) else "discursiva",
        }
        for q in question_rows
    ]

    # 2. Mapeia student_id → nome (para o relatório)
    instance_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/exam_instances"
        f"?exam_application_id=eq.{application_id}"
        f"&select=student_id,users!exam_instances_student_id_fkey(name)"
    )
    student_names: Dict[str, str] = {
        inst["student_id"]: ((inst.get("users") or {}).get("name") or "Aluno")
        for inst in instance_rows
    }
    valid_student_ids = set(student_names.keys())

    # 3. Split por QR — roda em thread para não bloquear o event loop
    try:
        split = await asyncio.to_thread(split_scanned_pdf, content, application_id)
    except Exception as exc:
        logger.exception("Falha ao processar o PDF escaneado (app %s)", application_id)
        raise HTTPException(
            status_code=400,
            detail="Não foi possível processar o PDF. Verifique se o arquivo não está corrompido.",
        ) from exc

    # 4. Para cada grupo identificado: upload + registro de submission
    identified_report: List[Dict[str, Any]] = []
    unknown_students: List[Dict[str, Any]] = []

    teacher_id = app_row.get("applied_by_teacher_id") or auth.user_id or ""
    school_id = klass.get("school_id") or ""
    school_name = school.get("name") or ""
    class_name = klass.get("name") or ""
    exam_title = template.get("title") or ""

    # Submissions já existentes desta aplicação, por aluno — para REUSAR em vez de
    # duplicar quando o professor reenvia o mesmo PDF (evita aluno repetido).
    existing_res = await db.execute(
        select(SubmissionDB).where(SubmissionDB.payload_json.like(f"%{application_id}%"))
    )
    existing_by_student: Dict[str, List[SubmissionDB]] = {}
    for _er in existing_res.scalars().all():
        try:
            _ep = json.loads(_er.payload_json)
        except (ValueError, TypeError):
            continue
        if _ep.get("exam_application_id") != application_id:
            continue
        existing_by_student.setdefault(_ep.get("id_aluno"), []).append(_er)

    for student_id, group in split.identified.items():
        if student_id not in valid_student_ids:
            # QR aponta para aluno que não pertence a esta aplicação — não enfileira.
            unknown_students.append({
                "student_id": student_id,
                "pages": group.pages,
            })
            continue

        storage_path = f"{application_id}/{student_id}.pdf"
        try:
            await _sb_storage_upload(
                SCANNED_EXAMS_BUCKET,
                storage_path,
                group.pdf_bytes or b"",
                content_type="application/pdf",
            )
        except Exception as exc:
            logger.exception(
                "Falha ao subir PDF do aluno %s (app %s)", student_id, application_id,
            )
            identified_report.append({
                "student_id": student_id,
                "student_name": student_names.get(student_id, "Aluno"),
                "pages": group.pages,
                "status": "upload_error",
            })
            continue

        payload = {
            "tipo": "prova_fisica",
            "id_escola": school_id,
            "nome_escola": school_name,
            "id_professor": teacher_id,
            "id_prova": template_id or application_id,
            "exam_application_id": application_id,
            "exam_template_id": template_id,
            "id_aluno": student_id,
            "nome_aluno": student_names.get(student_id, "Aluno"),
            "turma": class_name,
            "exam_title": exam_title,
            "scan_storage_path": f"{SCANNED_EXAMS_BUCKET}/{storage_path}",
            "scan_pages": group.pages,
            "questoes": questoes_template,
        }

        dup_rows = existing_by_student.get(student_id) or []
        if dup_rows:
            # Reenvio: REUTILIZA a submission existente (reinicia para nova leitura)
            # e remove eventuais duplicatas — assim o aluno não aparece repetido.
            row = dup_rows[0]
            row.status = SubmissionStatus.INTERPRETANDO_IA.value
            row.payload_json = json.dumps(payload, ensure_ascii=False)
            row.result_json = None
            row.error_message = None
            row.updated_at = _now()
            submission_id = row.submission_id
            for extra in dup_rows[1:]:
                await db.delete(extra)
        else:
            submission_id = f"phys_{uuid.uuid4().hex[:16]}"
            row = SubmissionDB(
                submission_id=submission_id,
                status=SubmissionStatus.INTERPRETANDO_IA.value,
                payload_json=json.dumps(payload, ensure_ascii=False),
                result_json=None,
                error_message=None,
                created_at=_now(),
                updated_at=_now(),
            )
            db.add(row)

        identified_report.append({
            "submission_id": submission_id,
            "student_id": student_id,
            "student_name": student_names.get(student_id, "Aluno"),
            "pages": group.pages,
            "status": "queued",
        })

    await db.commit()

    # Dispara apenas a LEITURA/interpretação em background. A nota só é calculada
    # depois, quando o professor conferir e clicar em "Seguir para correção".
    for item in identified_report:
        if item.get("status") != "queued":
            continue
        _dispatch_bg(_run_phys_job(item["submission_id"]))

    identified_report.sort(key=lambda r: r["student_name"].lower())

    return {
        "application_id": application_id,
        "total_pages": split.total_pages,
        "identified": identified_report,
        "unidentified_pages": split.unidentified_pages,
        "unknown_students": unknown_students,
    }


# ── 1. Trigger essay correction ───────────────────────────────────────────────

@app.post("/essay-submissions/{submission_id}/correct")
@limiter.limit("10/minute")
async def trigger_essay_correction(
    request: Request,
    submission_id: str,
    body: EssayCorrectRequest,
    auth: AuthInfo = Depends(verify_auth),
):
    """Dispara a correção de uma redação enviada pelo aluno."""
    # JWT auth: teacher_id must match the authenticated user
    if auth.user_id and auth.user_id != body.teacher_id:
        raise HTTPException(status_code=403, detail="teacher_id não corresponde ao usuário autenticado.")

    # Verify the submission belongs to this teacher
    subs = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/essay_submissions"
        f"?id=eq.{submission_id}"
        f"&select=id,status,essay_template_id,essay_templates(teacher_id)"
    )
    if not subs:
        raise HTTPException(status_code=404, detail="Submissão não encontrada.")
    sub = subs[0]
    template = sub.get("essay_templates") or {}
    if auth.user_id and template.get("teacher_id") != auth.user_id:
        raise HTTPException(status_code=403, detail="Sem permissão para corrigir esta redação.")

    # Idempotency: check for existing correction record
    existing = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/essay_corrections"
        f"?essay_submission_id=eq.{submission_id}"
        f"&select=status,updated_at"
    )
    if existing:
        current_status = existing[0].get("status")
        # Allow retry for "failed" or "correcting" stuck for >5 min
        is_stuck_correcting = False
        if current_status == "correcting":
            updated_at = existing[0].get("updated_at")
            if updated_at:
                try:
                    updated_dt = datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
                    is_stuck_correcting = (_now() - updated_dt).total_seconds() > 300
                except (ValueError, TypeError):
                    is_stuck_correcting = True
            else:
                is_stuck_correcting = True

        if current_status not in ("failed",) and not is_stuck_correcting:
            # Already correcting or corrected — return current status
            return {"submission_id": submission_id, "status": current_status, "message": "Correção já em andamento ou concluída."}

    # Create/reset correction record
    now = _now().isoformat()
    if existing:
        # Reset failed/stuck record
        await _sb_patch(
            f"{SUPABASE_URL}/rest/v1/essay_corrections?essay_submission_id=eq.{submission_id}",
            {"status": "correcting", "error_message": None, "updated_at": now}
        )
    else:
        # Create new record
        await _sb_post(
            f"{SUPABASE_URL}/rest/v1/essay_corrections",
            {"essay_submission_id": submission_id, "status": "correcting", "created_at": now, "updated_at": now}
        )

    # Update submission status
    await _sb_patch(
        f"{SUPABASE_URL}/rest/v1/essay_submissions?id=eq.{submission_id}",
        {"status": "correcting"}
    )

    # Dispatch background task
    task = asyncio.create_task(correct_essay_background(submission_id, body.teacher_id))
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)

    return {"submission_id": submission_id, "status": "correcting"}


# ── 2. List teacher's essay submissions ───────────────────────────────────────

@app.get("/teacher/essay-submissions")
@limiter.limit("30/minute")
async def list_teacher_essay_submissions(
    request: Request,
    teacher_id: str = Query(...),
    status: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=200),
    auth: AuthInfo = Depends(verify_auth),
):
    """Lista todas as submissões de redação dos alunos do professor."""
    if auth.user_id and auth.user_id != teacher_id:
        raise HTTPException(status_code=403, detail="Você só pode consultar suas próprias redações.")

    # Fetch submissions via Supabase (join through essay_templates + users in one query)
    url = (
        f"{SUPABASE_URL}/rest/v1/essay_submissions"
        f"?select=id,student_id,status,submitted_at,"
        f"users!essay_submissions_student_id_fkey(name),"
        f"essay_templates!inner(id,title,teacher_id,class_id,max_grade,classes(name)),"
        f"essay_corrections(status,ai_score_normalized,final_score,needs_human_review,reading_confidence,error_message)"
        f"&essay_templates.teacher_id=eq.{teacher_id}"
        f"&order=submitted_at.desc"
        f"&limit={limit}"
    )
    if status:
        url += f"&status=eq.{status}"

    rows = await _sb_get(url)

    items = []
    for row in rows:
        template = row.get("essay_templates") or {}
        raw_correction = row.get("essay_corrections")
        if isinstance(raw_correction, list):
            correction = raw_correction[0] if raw_correction else None
        elif isinstance(raw_correction, dict):
            correction = raw_correction
        else:
            correction = None
        user_data = row.get("users") or {}
        items.append({
            "submission_id": row["id"],
            "student_id": row["student_id"],
            "student_name": user_data.get("name", ""),
            "essay_template_id": template.get("id"),
            "essay_title": template.get("title"),
            "class_name": (template.get("classes") or {}).get("name"),
            "max_grade": template.get("max_grade"),
            "status": row["status"],
            "submitted_at": row["submitted_at"],
            "ai_score_normalized": correction.get("ai_score_normalized") if correction else None,
            "final_score": correction.get("final_score") if correction else None,
            "needs_human_review": correction.get("needs_human_review") if correction else False,
            "reading_confidence": correction.get("reading_confidence") if correction else None,
            "correction_status": correction.get("status") if correction else None,
            "error_message": correction.get("error_message") if correction else None,
        })

    return {"items": items, "count": len(items)}


# ── 3. Get single essay submission detail ─────────────────────────────────────

@app.get("/teacher/essay-submissions/{submission_id}")
async def get_teacher_essay_submission(
    submission_id: str,
    teacher_id: str = Query(...),
    auth: AuthInfo = Depends(verify_auth),
):
    """Retorna detalhe de uma submissão de redação com a correção da IA."""
    if auth.user_id and auth.user_id != teacher_id:
        raise HTTPException(status_code=403, detail="Você só pode consultar suas próprias redações.")

    rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/essay_submissions"
        f"?id=eq.{submission_id}"
        f"&select=id,student_id,file_url,status,submitted_at,"
        f"essay_templates!inner(id,title,teacher_id,max_grade),"
        f"essay_corrections(*)"
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Submissão não encontrada.")

    row = rows[0]
    template = row.get("essay_templates") or {}
    if auth.user_id and template.get("teacher_id") != auth.user_id:
        raise HTTPException(status_code=403, detail="Sem permissão para acessar esta redação.")

    # Fetch student name
    student_rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/users?id=eq.{row['student_id']}&select=name"
    )
    student_name = student_rows[0]["name"] if student_rows else ""

    raw_corr = row.get("essay_corrections")
    if isinstance(raw_corr, list):
        correction = raw_corr[0] if raw_corr else None
    elif isinstance(raw_corr, dict):
        correction = raw_corr
    else:
        correction = None

    return {
        "submission_id": row["id"],
        "student_id": row["student_id"],
        "student_name": student_name,
        "file_url": row["file_url"],
        "status": row["status"],
        "submitted_at": row["submitted_at"],
        "essay_title": template.get("title"),
        "max_grade": template.get("max_grade"),
        "essay_correction": correction,
    }


# ── 4. Teacher saves draft (review) ──────────────────────────────────────────

@app.patch("/teacher/essay-submissions/{submission_id}")
async def patch_teacher_essay_submission(
    submission_id: str,
    body: EssayPatchRequest,
    teacher_id: str = Query(...),
    auth: AuthInfo = Depends(verify_auth),
):
    """Professor salva nota final e feedback (rascunho)."""
    if auth.user_id and auth.user_id != teacher_id:
        raise HTTPException(status_code=403, detail="Você só pode editar suas próprias redações.")

    # Verify ownership
    rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/essay_submissions"
        f"?id=eq.{submission_id}"
        f"&select=id,essay_templates!inner(teacher_id)"
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Submissão não encontrada.")
    template = rows[0].get("essay_templates") or {}
    if auth.user_id and template.get("teacher_id") != auth.user_id:
        raise HTTPException(status_code=403, detail="Sem permissão.")

    # Update correction
    now = _now().isoformat()
    updated = await _sb_patch(
        f"{SUPABASE_URL}/rest/v1/essay_corrections?essay_submission_id=eq.{submission_id}",
        {
            "final_score": body.final_score,
            "teacher_feedback": body.teacher_feedback,
            "status": "reviewing",
            "updated_at": now,
        }
    )
    # Also update submission status
    await _sb_patch(
        f"{SUPABASE_URL}/rest/v1/essay_submissions?id=eq.{submission_id}",
        {"status": "reviewing"}
    )

    return {"ok": True, "essay_correction": updated[0] if updated else None}


# ── 5. Teacher finalizes correction ──────────────────────────────────────────

@app.post("/teacher/essay-submissions/{submission_id}/finalize")
async def finalize_essay_submission(
    submission_id: str,
    teacher_id: str = Query(...),
    auth: AuthInfo = Depends(verify_auth),
):
    """Finaliza a correção da redação, liberando o resultado para o aluno."""
    if auth.user_id and auth.user_id != teacher_id:
        raise HTTPException(status_code=403, detail="Você só pode finalizar suas próprias redações.")

    # Verify ownership and current status
    rows = await _sb_get(
        f"{SUPABASE_URL}/rest/v1/essay_submissions"
        f"?id=eq.{submission_id}"
        f"&select=id,status,essay_templates!inner(teacher_id)"
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Submissão não encontrada.")
    row = rows[0]
    template = row.get("essay_templates") or {}
    if auth.user_id and template.get("teacher_id") != auth.user_id:
        raise HTTPException(status_code=403, detail="Sem permissão.")

    current_status = row.get("status")
    if current_status not in ("reviewing", "corrected"):
        raise HTTPException(
            status_code=409,
            detail=f"Não é possível finalizar com status '{current_status}'. Esperado: 'reviewing' ou 'corrected'."
        )

    now = _now().isoformat()
    await _sb_patch(
        f"{SUPABASE_URL}/rest/v1/essay_corrections?essay_submission_id=eq.{submission_id}",
        {"status": "finalized", "finalized_at": now, "updated_at": now}
    )
    await _sb_patch(
        f"{SUPABASE_URL}/rest/v1/essay_submissions?id=eq.{submission_id}",
        {"status": "finalized"}
    )

    return {"submission_id": submission_id, "status": "finalized"}


# ── Extração de questões de PDF via IA ───────────────────────────────────────

import re as _re

_EXTRACT_QUESTIONS_PROMPT = """
Você é um especialista em extrair questões de provas a partir de imagens de documentos.

Analise as imagens e extraia TODAS as questões encontradas.
As imagens são páginas numeradas a partir de 0 (primeira imagem = página 0, segunda = página 1, etc.).

Para cada questão, retorne um objeto JSON com:
- "statement": o enunciado da questão. Se a questão tiver sub-itens (ver "items"), aqui vai APENAS o enunciado/contexto COMPARTILHADO (a parte comum antes dos itens a, b, c).
- "question_type": "multiple_choice" se for objetiva (o aluno marca UMA alternativa), senão "essay". Para questões com sub-itens, use "essay".
- "options": lista de strings com o texto de cada alternativa (apenas múltipla escolha simples, senão []).
- "answer_key": a letra da alternativa correta se indicada (ex: "a"), ou "" se não souber / for dissertativa.
- "points": pontuação da questão se indicada no documento, senão 1.
- "skill_tags": lista vazia [].
- "items": use SOMENTE quando a questão tiver sub-itens a), b), c)... que exigem CADA UM a sua própria resposta. Caso contrário, []. Cada item é um objeto:
    {"label": "a", "statement": "enunciado só do item", "question_type": "essay" ou "multiple_choice", "options": [...], "answer_key": "", "points": 1}
  - O "statement" do item NÃO repete o contexto compartilhado — só a tarefa daquele item.
  - Cada item pode ser discursivo OU múltipla escolha, de forma independente.

⚠️ DISTINÇÃO CRÍTICA — sub-itens ("items") vs. alternativas ("options"):
- Se a), b), c)... são TAREFAS/PERGUNTAS distintas, cada uma exigindo resposta própria
  (ex.: "a) Converta a velocidade para m/s. b) Calcule a distância percorrida.") → use "items" e deixe "options": [].
- Se a), b), c)... são opções das quais o aluno escolhe UMA
  (ex.: "a) 10 m/s   b) 20 m/s   c) 30 m/s") → é múltipla escolha: use "options" e deixe "items": [].

- "has_image": true se a questão contém uma figura/gráfico/diagrama visual, false caso contrário.
- "image_crop": OBRIGATÓRIO se has_image=true. Objeto com coordenadas para recortar SOMENTE a figura/diagrama (NÃO a página inteira, NÃO o enunciado em texto — apenas a ilustração visual):
  {"page": 0, "left": 10, "top": 40, "right": 90, "bottom": 75}
  Todos os valores são PERCENTUAIS (0-100) relativos às dimensões da página.
  - "page": índice da página onde a figura está (0-based).
  - "left": borda esquerda da figura (% da largura da página).
  - "top": borda superior da figura (% da altura da página).
  - "right": borda direita da figura (% da largura da página).
  - "bottom": borda inferior da figura (% da altura da página).
  Adicione ~3% de margem ao redor da figura real para não cortar bordas.
  Exemplo: uma figura que ocupa o centro da página poderia ter: {"page": 0, "left": 15, "top": 35, "right": 85, "bottom": 65}

REGRAS CRÍTICAS DE FORMATAÇÃO MATEMÁTICA:
- TODAS as expressões matemáticas DEVEM estar entre $$ (dois cifrões de cada lado).
- Correto: "as forças $$\\vec{F}_1$$ e $$\\vec{F}_2$$ são aplicadas"
- Correto: "o ângulo $$\\theta$$ sem mudar o módulo de $$\\vec{F}_1$$"
- ERRADO: "as forças \\vec{F}_1 e \\vec{F}_2" (falta $$)
- ERRADO: "as forças \\(\\vec{F}_1\\)" (delimitador errado)
- Isso se aplica a QUALQUER símbolo matemático: variáveis ($$x$$, $$F$$), letras gregas ($$\\alpha$$, $$\\theta$$), frações ($$\\frac{a}{b}$$), vetores ($$\\vec{v}$$), etc.
- Dentro do JSON, use barras duplas para escape: $$\\\\vec{F}_1$$ no JSON resulta em $$\\vec{F}_1$$.

Regras gerais:
- Extraia TODAS as questões, na ordem em que aparecem no documento.
- Preserve a formatação do enunciado (quebras de linha, listas).
- Se o enunciado referenciar uma imagem/figura, inclua "[IMAGEM]" no local da imagem no texto.
- NÃO invente questões. Extraia apenas o que está no documento.

Retorne APENAS JSON válido (sem markdown, sem code fences):
{"questions": [...]}
"""


_LOOSE_CMD_RES = (
    # \vec{...}, \frac{..}{..}, \sqrt{..}, \text{..} (com sub/sobrescrito opcional)
    r'(\\(?:vec|frac|sqrt|overline|underline|hat|bar|dot|tilde|mathbf|mathrm|text)'
    r'\{[^}]*\}(?:\{[^}]*\})?(?:_\{?[^}\s]*\}?)?(?:\^[^}\s]*)?)',
    r'(\\(?:vec|frac|sqrt|overline|underline|hat|bar|dot|tilde|mathbf|mathrm|text)'
    r'\{[^}]*\}(?:\{[^}]*\})?(?:\^[^}\s]*)?(?:_\{?[^}\s]*\}?)?)',
    # letras gregas / operadores soltos
    r'(\\(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega|Alpha|Beta|Gamma|Delta|Epsilon|Theta|Lambda|Pi|Sigma|Phi|Psi|Omega|infty|partial|nabla|pm|mp|times|cdot|div|leq|geq|neq|approx|equiv|sum|prod|int)'
    r'(?:_\{?[^}\s]*\}?)?(?:\^[^}\s]*)?)',
)


def _fix_latex_delimiters(text: str) -> str:
    """Normaliza notação LaTeX para os delimitadores $$ usados pelo frontend.

    Comandos LaTeX soltos (sem delimitador) são envolvidos em $$ — mas SOMENTE
    fora de blocos $$...$$ já existentes. Sem essa trava, um \\text{...} dentro de
    uma expressão já delimitada era re-envolvido, inserindo $$ no meio e quebrando
    a renderização (ex.: `$$72\\ \\text{km/h}$$` virava `$$72\\ $$\\text{km/h}$$`)."""
    if not text:
        return text
    # 1-3. Converte outros delimitadores para $$...$$ (no texto inteiro).
    text = _re.sub(r'\\\((.+?)\\\)', r'$$\1$$', text)
    text = _re.sub(r'\\\[(.+?)\\\]', r'$$\1$$', text)
    text = _re.sub(r'(?<!\$)\$(?!\$)(.+?)(?<!\$)\$(?!\$)', r'$$\1$$', text)

    # 4-5. Envolve comandos soltos em $$ — aplicando CADA padrão só nos trechos
    # fora de blocos $$...$$. Re-divide a cada padrão para que um $$ recém-criado
    # (ex.: ao envolver \frac{...}) proteja seu conteúdo do padrão seguinte (senão
    # uma letra grega dentro do \frac seria re-envolvida: \frac{$$\Delta$$ s}).
    def _apply_outside(s: str, pattern: str) -> str:
        return "".join(
            p if (p.startswith("$$") and p.endswith("$$")) else _re.sub(pattern, r'$$\1$$', p)
            for p in _re.split(r'(\$\$.+?\$\$)', s)
        )

    for pat in _LOOSE_CMD_RES:
        text = _apply_outside(text, pat)

    # 6. Junta blocos colados ($$a$$$$b$$ → $$ab$$, o que também repara $$ posto
    # no meio de uma expressão pela IA) e colapsa cifrões redundantes.
    text = text.replace("$$$$", "")
    text = _re.sub(r'\${3,}', '$$', text)
    return text


# ── Mini-chat IA para gerar LaTeX a partir de descrição em português ─────────

class LatexChatMessage(BaseModel):
    role: str
    content: str


class LatexChatRequest(BaseModel):
    messages: List[LatexChatMessage]


_LATEX_CHAT_PROMPT = """
Você é um assistente especializado em converter descrições de equações matemáticas e físicas para código LaTeX, voltado para professores brasileiros que não conhecem LaTeX.

REGRAS:
1. Responda SEMPRE com JSON válido no formato exato:
   {"message": "explicação curta em português", "latex": "código LaTeX puro"}
2. O campo "latex" deve conter APENAS o código LaTeX da equação, SEM delimitadores ($, $$, \\(, \\[), SEM markdown e SEM nenhum texto fora do código.
3. Se o usuário pedir uma equação conhecida (ex: "Equação de Bernoulli", "Lei de Ohm", "fórmula de Bhaskara"), retorne a forma padrão mais usada no ensino médio/superior brasileiro.
4. Se o usuário pedir uma modificação da equação anterior (ex: "troca a constante por k", "deixa só com 2 termos"), aplique a alteração mantendo o resto.
5. Se a descrição for ambígua ou não for uma equação, retorne "latex": "" e use "message" para fazer uma pergunta curta de esclarecimento.
6. Use sintaxe LaTeX compatível com KaTeX: \\frac{}{}, \\sqrt{}, \\vec{}, \\rho, \\theta, \\sum, \\int, etc.

Exemplos de resposta (já como JSON final):
- Entrada do usuário: "Equação de Bernoulli"
  Saída: {"message": "Equação de Bernoulli para escoamento incompressível:", "latex": "P + \\\\frac{1}{2}\\\\rho v^2 + \\\\rho g h = \\\\text{const}"}
- Entrada: "Segunda lei de Newton"
  Saída: {"message": "Segunda lei de Newton:", "latex": "\\\\vec{F} = m\\\\vec{a}"}
- Entrada: "fórmula de Bhaskara"
  Saída: {"message": "Fórmula de Bhaskara:", "latex": "x = \\\\frac{-b \\\\pm \\\\sqrt{b^2 - 4ac}}{2a}"}
- Entrada: "abc"
  Saída: {"message": "Não entendi qual equação você quer. Pode descrever, por exemplo: 'Equação de Bernoulli' ou 'soma de PA'?", "latex": ""}

Retorne APENAS o JSON, sem markdown e sem texto extra.
"""


@app.post("/ai/latex-chat")
@limiter.limit("30/minute")
async def latex_chat(
    request: Request,
    body: LatexChatRequest,
    auth: AuthInfo = Depends(verify_auth),
):
    """Recebe o histórico do mini-chat e devolve a próxima resposta da IA
    com a equação em LaTeX já formatada."""
    from openai import OpenAI

    valid_messages = [
        {"role": m.role, "content": m.content.strip()}
        for m in body.messages
        if m.role in ("user", "assistant") and m.content and m.content.strip()
    ]
    if not valid_messages:
        raise HTTPException(status_code=400, detail="Mensagens vazias.")

    # Limita histórico para controlar custo/latência
    valid_messages = valid_messages[-12:]

    client = OpenAI()
    try:
        resp = client.chat.completions.create(
            model="gpt-5.2",
            messages=[
                {"role": "system", "content": _LATEX_CHAT_PROMPT},
                *valid_messages,
            ],
            response_format={"type": "json_object"},
        )
    except Exception as exc:
        logger.error("Erro na chamada OpenAI para latex-chat: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="Erro ao consultar a IA. Tente novamente.",
        )

    raw = (resp.choices[0].message.content or "").strip()
    if raw.startswith("```"):
        raw = raw.split("\n", 1)[-1]
    if raw.endswith("```"):
        raw = raw[:-3].strip()

    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        logger.warning("latex-chat: resposta não-JSON: %s", raw[:300])
        return {"message": raw, "latex": ""}

    return {
        "message": str(data.get("message") or "").strip(),
        "latex": str(data.get("latex") or "").strip(),
    }


@app.post("/extract-questions")
@limiter.limit("10/minute")
async def extract_questions(
    request: Request,
    file: UploadFile = File(...),
    auth: AuthInfo = Depends(verify_auth),
):
    """Recebe um PDF e usa IA para extrair as questões automaticamente."""
    import tempfile
    import os
    from pipeline.corrector import _pdf_to_images, _pil_to_data_url
    from openai import OpenAI

    # Validar tipo de arquivo
    filename = (file.filename or "").lower()
    if not filename.endswith(".pdf"):
        raise HTTPException(
            status_code=400,
            detail="Apenas arquivos PDF são suportados no momento.",
        )

    # Validar tamanho (máx 20 MB)
    contents = await file.read()
    if len(contents) > 20 * 1024 * 1024:
        raise HTTPException(
            status_code=400,
            detail="Arquivo muito grande. Máximo permitido: 20 MB.",
        )

    # Salvar em arquivo temporário
    fd, tmp_path = tempfile.mkstemp(suffix=".pdf")
    try:
        os.close(fd)
        with open(tmp_path, "wb") as f:
            f.write(contents)

        # Converter PDF em imagens
        try:
            images = _pdf_to_images(tmp_path)
        except Exception as exc:
            logger.error("Erro ao converter PDF em imagens: %s", exc)
            raise HTTPException(
                status_code=400,
                detail="Não foi possível processar o PDF. Verifique se o arquivo não está corrompido.",
            )

        if not images:
            raise HTTPException(
                status_code=400,
                detail="O PDF não contém páginas.",
            )

        # Limitar a 20 páginas para evitar custos excessivos
        if len(images) > 20:
            images = images[:20]
            logger.warning("PDF com mais de 20 páginas — apenas as 20 primeiras serão processadas.")

        # Montar conteúdo para a API de visão
        content = [{"type": "input_text", "text": "Extraia todas as questões deste documento de prova. Lembre-se: use $$ ao redor de TODA expressão matemática no statement."}]
        for idx, img in enumerate(images):
            data_url = _pil_to_data_url(img)
            content.append({"type": "input_text", "text": f"Página {idx}:"})
            content.append({"type": "input_image", "image_url": data_url})

        # Chamar OpenAI
        client = OpenAI()
        try:
            resp = client.responses.create(
                model="gpt-5.2",
                instructions=_EXTRACT_QUESTIONS_PROMPT,
                input=[{"role": "user", "content": content}],
            )
        except Exception as exc:
            logger.error("Erro na chamada OpenAI para extração: %s", exc)
            raise HTTPException(
                status_code=502,
                detail="Erro ao processar documento com IA. Tente novamente.",
            )

        # Parsear resposta
        raw = resp.output_text.strip()
        # Remover possível markdown code fence
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[-1]
        if raw.endswith("```"):
            raw = raw[:-3].strip()

        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            logger.error("Resposta da IA não é JSON válido: %s", raw[:500])
            raise HTTPException(
                status_code=502,
                detail="A IA retornou uma resposta inválida. Tente novamente.",
            )

        questions = data.get("questions", [])

        # Pós-processar cada questão
        for q in questions:
            q.setdefault("statement", "")
            q.setdefault("question_type", "essay")
            q.setdefault("options", [])
            q.setdefault("answer_key", "")
            q.setdefault("points", 1)
            q.setdefault("skill_tags", [])

            # Corrigir delimitadores LaTeX no enunciado e opções
            q["statement"] = _fix_latex_delimiters(q["statement"])
            q["options"] = [_fix_latex_delimiters(opt) for opt in q["options"]]

            # Normalizar sub-itens (questão composta), se houver
            norm_items = []
            for it in (q.get("items") or []):
                if not isinstance(it, dict):
                    continue
                it_type = "multiple_choice" if it.get("question_type") == "multiple_choice" else "essay"
                norm_items.append({
                    "label": str(it.get("label") or "").strip().lower(),
                    "statement": _fix_latex_delimiters(it.get("statement") or ""),
                    "question_type": it_type,
                    "options": [_fix_latex_delimiters(o) for o in (it.get("options") or [])],
                    "answer_key": str(it.get("answer_key") or "").strip(),
                    "points": it.get("points") or 1,
                })
            q["items"] = norm_items

            # Recortar imagem da questão usando bounding box
            image_data = None
            if q.get("has_image") and q.get("image_crop"):
                try:
                    crop = q["image_crop"]
                    page_idx = int(crop.get("page", 0))
                    if 0 <= page_idx < len(images):
                        page_img = images[page_idx]
                        pw, ph = page_img.size

                        left = int(pw * max(0, float(crop.get("left", 0))) / 100)
                        top = int(ph * max(0, float(crop.get("top", 0))) / 100)
                        right = int(pw * min(100, float(crop.get("right", 100))) / 100)
                        bottom = int(ph * min(100, float(crop.get("bottom", 100))) / 100)

                        # Validar que a região faz sentido
                        if right > left + 10 and bottom > top + 10:
                            cropped = page_img.crop((left, top, right, bottom))
                            image_data = _pil_to_data_url(cropped)
                            logger.info(
                                "Imagem recortada: página %d, (%d,%d)-(%d,%d) de (%d,%d)",
                                page_idx, left, top, right, bottom, pw, ph,
                            )
                        else:
                            logger.warning("Bounding box inválido (muito pequeno): %s", crop)
                except Exception as exc:
                    logger.warning("Erro ao recortar imagem da questão: %s", exc)

            q["image_data"] = image_data
            # Limpar campos internos que o frontend não precisa
            q.pop("has_image", None)
            q.pop("image_crop", None)

        return {"questions": questions}

    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


# ── Extração de GABARITO de PDF via IA ───────────────────────────────────────

_EXTRACT_ANSWER_KEY_PROMPT = """
Você é um especialista em ler GABARITOS (respostas corretas) de provas a partir de imagens.

Você recebe:
- A lista de questões da prova. Cada entrada tem um "id" (string), o tipo e o enunciado.
  - Questões com sub-itens aparecem como entradas separadas com id "3a", "3b" etc.
    (item a da questão 3, item b da questão 3...). Trate CADA item como uma resposta independente.
- As imagens de um documento de gabarito/resolução.

Para cada entrada da lista, localize a resposta correta no documento e retorne (use exatamente o "id" recebido):
- Se tipo = "multiple_choice": APENAS a LETRA da alternativa correta (a, b, c, d ou e), em minúsculo.
- Se tipo = "essay" (discursiva): transcreva a RESOLUÇÃO COMPLETA do professor (passo a passo: dados, fórmulas, desenvolvimento) terminando na RESPOSTA FINAL — transcreva TUDO que estiver escrito, NÃO resuma nem registre só a resposta final. Preserve a ordem e as quebras de linha.
  - Para valores/respostas curtas com número e unidade (ex.: "5 m/s", "36 km", "140 m", "0 m", "8 m/s²"), escreva em TEXTO SIMPLES, sem LaTeX.
  - Use $$...$$ APENAS para fórmulas/equações de verdade (ex.: $$F = m \\cdot a$$). Coloque a expressão INTEIRA em UM ÚNICO par $$...$$. NUNCA coloque $$ no meio de uma expressão, não aninhe $$ e não envolva unidades soltas em $$.
- Se não encontrar a resposta de uma entrada no documento, retorne "" para ela.

Associe cada resposta pelo "id". NÃO invente respostas que não estejam no documento.

Retorne APENAS JSON válido (sem markdown, sem code fences):
{"respostas": [{"id": "1", "gabarito": "a"}, {"id": "3a", "gabarito": "..."}, {"id": "3b", "gabarito": "b"}]}
"""


def _pdf_to_vision_data_urls(
    pdf_bytes: bytes,
    scale: float = 3.0,
    max_side: int = 2400,
    max_pages: int = 20,
    quality: int = 90,
) -> List[str]:
    """Renderiza um PDF em data-URLs JPEG para a Vision com USO DE MEMÓRIA LIMITADO.

    Processa PÁGINA A PÁGINA, liberando cada imagem após codificar; limita a maior
    dimensão a `max_side`; e usa JPEG no lugar de PNG. Isso evita o OOM ("Killed" no
    Railway) que ocorria ao renderizar um scan grande INTEIRO a 3x em PNG e segurar
    todas as páginas na memória ao mesmo tempo. Mantém o realce de OCR
    (`_enhance_for_ocr`) e a escala 3x para páginas A4 normais (que ficam < max_side)."""
    import base64
    from io import BytesIO
    import pypdfium2 as pdfium
    from pipeline.corrector import _enhance_for_ocr

    urls: List[str] = []
    pdf = pdfium.PdfDocument(BytesIO(pdf_bytes))
    try:
        total = min(len(pdf), max_pages)
        if len(pdf) > max_pages:
            logger.warning("Gabarito com mais de %d páginas — só as %d primeiras serão lidas.", max_pages, max_pages)
        for i in range(total):
            pil = pdf[i].render(scale=scale).to_pil()
            try:
                pil = _enhance_for_ocr(pil)
                w, h = pil.size
                longest = max(w, h)
                if longest > max_side:
                    factor = max_side / float(longest)
                    pil = pil.resize((max(1, int(w * factor)), max(1, int(h * factor))))
                if pil.mode != "RGB":
                    pil = pil.convert("RGB")
                buf = BytesIO()
                pil.save(buf, format="JPEG", quality=quality)
                urls.append("data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("utf-8"))
            finally:
                try:
                    pil.close()
                except Exception:
                    pass
        return urls
    finally:
        pdf.close()


async def _extract_answer_key_from_pdf(
    content: bytes, lista: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Lê um PDF de gabarito + a lista compacta de questões (`[{id, tipo, enunciado}]`)
    e devolve `[{id, gabarito}]` via Vision (letra p/ MC, texto p/ discursiva).

    Ponto único da leitura por IA: reaproveitado por `/extract-answer-key` (que só
    devolve ao frontend) e por `/exam-applications/{id}/upload-gabarito` (que grava
    o resultado no `answer_key`). O render é feito com memória limitada
    (`_pdf_to_vision_data_urls`) e tanto ele quanto a chamada OpenAI rodam em thread
    para não travar o event loop."""
    from openai import OpenAI

    try:
        data_urls = await asyncio.to_thread(_pdf_to_vision_data_urls, content)
    except Exception as exc:
        logger.error("Erro ao converter PDF de gabarito em imagens: %s", exc)
        raise HTTPException(
            status_code=400,
            detail="Não foi possível processar o PDF. Verifique se o arquivo não está corrompido.",
        )

    if not data_urls:
        raise HTTPException(status_code=400, detail="O PDF não contém páginas.")

    content_parts: List[Dict[str, Any]] = [
        {
            "type": "input_text",
            "text": (
                "Questões da prova (JSON):\n"
                f"{json.dumps(lista, ensure_ascii=False)}\n\n"
                "Imagens do gabarito a seguir."
            ),
        }
    ]
    for idx, url in enumerate(data_urls):
        content_parts.append({"type": "input_text", "text": f"Página {idx}:"})
        content_parts.append({"type": "input_image", "image_url": url})

    client = OpenAI()
    try:
        resp = await asyncio.to_thread(
            lambda: client.responses.create(
                model="gpt-5.2",
                instructions=_EXTRACT_ANSWER_KEY_PROMPT,
                input=[{"role": "user", "content": content_parts}],
            )
        )
    except Exception as exc:
        logger.error("Erro na chamada OpenAI para extração de gabarito: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="Erro ao processar o gabarito com IA. Tente novamente.",
        )

    raw = (resp.output_text or "").strip()
    if raw.startswith("```"):
        raw = raw.split("\n", 1)[-1]
    if raw.endswith("```"):
        raw = raw[:-3].strip()

    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        logger.error("Resposta da IA (gabarito) não é JSON válido: %s", raw[:500])
        raise HTTPException(
            status_code=502,
            detail="A IA retornou uma resposta inválida. Tente novamente.",
        )

    out: List[Dict[str, Any]] = []
    for r in data.get("respostas", []):
        # `id` é a chave nova (string, ex. "3a"); aceita `numero` legado.
        rid = r.get("id")
        if rid is None:
            rid = r.get("numero")
        rid = str(rid).strip() if rid is not None else ""
        if not rid:
            continue
        gabarito = str(r.get("gabarito") or "").strip()
        if gabarito:
            gabarito = _fix_latex_delimiters(gabarito)
        out.append({"id": rid, "gabarito": gabarito})
    return out


def _compact_questions_for_vision(questoes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Lista compacta de questões para o prompt (limita o enunciado p/ custo).
    `id` (string) é a chave: "1" para simples, "3a"/"3b" para itens compostos."""
    def _qid(q: Dict[str, Any]) -> str:
        rid = q.get("id")
        if rid is None:
            rid = q.get("numero") if q.get("numero") is not None else q.get("number")
        return str(rid) if rid is not None else ""

    return [
        {
            "id": _qid(q),
            "tipo": q.get("tipo") or q.get("question_type") or "essay",
            "enunciado": (q.get("enunciado") or q.get("statement") or "")[:500],
        }
        for q in questoes
    ]


@app.post("/extract-answer-key")
@limiter.limit("10/minute")
async def extract_answer_key(
    request: Request,
    file: UploadFile = File(...),
    questions: str = Form(...),
    auth: AuthInfo = Depends(verify_auth),
):
    """Recebe um PDF de gabarito + a lista de questões (JSON) e devolve, por
    número de questão, a resposta correta (letra para MC, texto para discursiva)."""
    filename = (file.filename or "").lower()
    if not filename.endswith(".pdf"):
        raise HTTPException(
            status_code=400,
            detail="Apenas arquivos PDF são suportados no momento.",
        )

    try:
        questoes = json.loads(questions)
        if not isinstance(questoes, list) or not questoes:
            raise ValueError("lista vazia")
    except (json.JSONDecodeError, ValueError):
        raise HTTPException(status_code=400, detail="Lista de questões inválida.")

    contents = await file.read()
    if len(contents) > 20 * 1024 * 1024:
        raise HTTPException(
            status_code=400,
            detail="Arquivo muito grande. Máximo permitido: 20 MB.",
        )

    lista = _compact_questions_for_vision(questoes)
    out = await _extract_answer_key_from_pdf(contents, lista)
    return {"respostas": out}
