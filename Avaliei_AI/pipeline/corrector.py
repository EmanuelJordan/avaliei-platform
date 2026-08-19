import asyncio
import io
import json
import logging
import re
import tempfile
import urllib.parse
from datetime import datetime
from typing import Dict, Any, List, Optional, Tuple
import httpx
import os

logger = logging.getLogger(__name__)

import pypdfium2 as pdfium
from PIL import Image, ImageEnhance, ImageOps
from openai import OpenAI


client = OpenAI()  # usa OPENAI_API_KEY do .env

# Domínios autorizados para download de PDFs (usado pelo fluxo de redações).
# Apenas origens confiáveis (Supabase Storage) são permitidas.
_ALLOWED_HOSTNAMES = {
    "supabase.co",
    "supabase.in",
    "supabase.net",
}


def _validate_pdf_url(url: str) -> None:
    """Valida que a URL é de uma origem autorizada (Supabase Storage)
    para prevenir ataques SSRF (Server-Side Request Forgery)."""
    try:
        parsed = urllib.parse.urlparse(url)
    except Exception as exc:
        raise ValueError(f"URL malformada: {url}") from exc

    if parsed.scheme != "https":
        raise ValueError(
            f"Apenas URLs HTTPS são permitidas para download de PDF. "
            f"Recebido: scheme='{parsed.scheme}'"
        )

    hostname = (parsed.hostname or "").lower()
    if not any(
        hostname == domain or hostname.endswith("." + domain)
        for domain in _ALLOWED_HOSTNAMES
    ):
        raise ValueError(
            f"Domínio não autorizado para download de PDF: '{hostname}'. "
            f"Permitidos: {', '.join(_ALLOWED_HOSTNAMES)}"
        )


async def _download_pdf(url: str) -> str:
    """Baixa um PDF para um arquivo temporário (fluxo de redações).
    Valida o domínio antes de fazer a requisição (proteção SSRF)."""
    _validate_pdf_url(url)  # levanta ValueError se domínio não autorizado
    async with httpx.AsyncClient(timeout=60, follow_redirects=False) as http:
        r = await http.get(url)
        r.raise_for_status()
        fd, path = tempfile.mkstemp(suffix=".pdf")
        os.close(fd)
        with open(path, "wb") as f:
            f.write(r.content)
        return path


def _pdf_to_images(pdf_path: str) -> List[Image.Image]:
    pdf = pdfium.PdfDocument(pdf_path)
    imgs = []
    for page in pdf:
        img = page.render(scale=3).to_pil()
        imgs.append(_enhance_for_ocr(img))
    return imgs


def _enhance_for_ocr(img: Image.Image) -> Image.Image:
    """Realça o scan antes de mandar para a IA: equaliza o branco do papel,
    puxa o contraste do traço da caneta e dá uma leve nitidez. Conservador o
    bastante para não saturar um scan já limpo."""
    if img.mode != "RGB":
        img = img.convert("RGB")
    img = ImageOps.autocontrast(img, cutoff=1)
    img = ImageEnhance.Contrast(img).enhance(1.35)
    img = ImageEnhance.Sharpness(img).enhance(1.2)
    return img


def _pil_to_data_url(img: Image.Image) -> str:
    import base64
    from io import BytesIO
    buf = BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
    return f"data:image/png;base64,{b64}"

def _estimate_precision(transcricao: str) -> float:
    t = transcricao.upper()
    illegible = t.count("[ILEGÍVEL]")
    penalty = illegible * 0.12
    if len(transcricao) < 30:
        penalty += 0.15
    return max(0.0, min(1.0, 1.0 - penalty))

def _responses_create_deterministic(model: str, instructions: str, model_input: Any):
    """Chama a Responses API tentando parâmetros determinísticos (temperature=0,
    seed) para reduzir a variação da nota entre execuções. Alguns modelos de
    raciocínio recusam esses parâmetros — nesse caso, refaz a chamada sem eles.
    A ancoragem por prompt continua sendo a principal alavanca de consistência."""
    try:
        return client.responses.create(
            model=model,
            instructions=instructions,
            input=model_input,
            temperature=0,
            seed=7,
        )
    except TypeError:
        # SDK não aceita esses kwargs nesta versão.
        return client.responses.create(model=model, instructions=instructions, input=model_input)
    except Exception as exc:  # modelo pode recusar temperature/seed (HTTP 400)
        msg = str(exc).lower()
        if any(t in msg for t in ("temperature", "seed", "unsupported", "unknown", "not supported")):
            logger.info("Modelo recusou parâmetros determinísticos; refazendo sem eles.")
            return client.responses.create(model=model, instructions=instructions, input=model_input)
        raise


def interpretar_gabarito(questoes: List[Dict[str, Any]], model: str = "gpt-5.2") -> Dict[str, Dict[str, Any]]:
    """Lê o gabarito/resolução do professor (texto + imagem opcional) de cada
    questão discursiva e devolve, por id, a interpretação da IA (resposta final
    identificada, resumo do método, confiança, observação). Uma única chamada
    batched. Usado pela janela unificada de gabarito para o professor conferir,
    lado a lado, se a IA leu/entendeu a resolução. Cada item de `questoes` deve ter
    `id`, `enunciado`, `gabarito` (texto) e, opcionalmente, `gabarito_imagem` (URL)."""
    if not questoes:
        return {}

    lista_prompt = [
        {
            "id": q["id"],
            "enunciado": (q.get("enunciado") or "")[:1500],
            "gabarito": (q.get("gabarito") or "")[:4000],
        }
        for q in questoes
    ]
    content: List[Dict[str, Any]] = [
        {
            "type": "input_text",
            "text": (
                "Questões e resolução do professor (JSON):\n"
                f"{json.dumps(lista_prompt, ensure_ascii=False)}"
            ),
        }
    ]
    for q in questoes:
        img = q.get("gabarito_imagem")
        if img:
            content.append({"type": "input_text", "text": f"Imagem do gabarito da questão {q['id']}:"})
            content.append({"type": "input_image", "image_url": img})

    try:
        resp = _responses_create_deterministic(
            model=model,
            instructions=INTERPRET_GABARITO_SYSTEM,
            model_input=[{"role": "user", "content": content}],
        )
        raw = (resp.output_text or "").strip()
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[-1]
        if raw.endswith("```"):
            raw = raw[:-3].strip()
        data = json.loads(raw)
    except Exception as exc:
        logger.error("Falha ao interpretar gabarito: %s", exc)
        return {}

    out: Dict[str, Dict[str, Any]] = {}
    for item in data.get("itens", []):
        rid = str(item.get("id") or "").strip()
        if not rid:
            continue
        out[rid] = {
            "resposta_final": str(item.get("resposta_final") or ""),
            "resolucao_resumo": str(item.get("resolucao_resumo") or ""),
            "confianca": float(item.get("confianca", 0.0) or 0.0),
            "observacao": str(item.get("observacao") or ""),
        }
    return out



# ────────────────────────────────────────────────────────────────────────────
# Pipeline de correção de PROVAS FÍSICAS (Módulo 3)
# ────────────────────────────────────────────────────────────────────────────

PHYSICAL_EXTRACT_INSTRUCTIONS = """
Você é um leitor de provas físicas escaneadas em PDF.

Você recebe:
- Imagens das páginas do exame de UM aluno (capa + folhas de resposta), na ordem.
- Uma lista de questões. Cada entrada tem um "id" (string), o tipo
  (multipla_escolha ou discursiva) e, para MC, as opções com letras (a, b, c...).
  - Questões compostas têm itens identificados como "3a", "3b" etc. — o item "a"
    da questão 3, o item "b" da questão 3, e assim por diante. Trate CADA item
    como uma resposta independente, com seu próprio "id".

Cada questão de múltipla escolha traz um campo "multi":
- "multi": false → resposta ÚNICA (bolinha/círculo). O aluno preenche um só círculo.
- "multi": true  → MÚLTIPLAS respostas (checkbox/quadrado). O aluno pode preencher VÁRIOS quadrados.

Sua tarefa, para CADA entrada da lista (use exatamente o "id" recebido):
- Se o tipo for "multipla_escolha" e "multi" for false: identifique a ÚNICA letra MARCADA pelo aluno (a, b, c, d ou e). Retorne em "letra", minúscula.
  - Se nenhuma alternativa estiver claramente marcada, retorne "letra": "".
  - Se mais de uma estiver marcada (rasura), retorne "letra": "".
- Se o tipo for "multipla_escolha" e "multi" for true: identifique TODAS as letras marcadas pelo aluno e retorne a lista em "letras" (minúsculas). Se nenhuma estiver marcada, retorne "letras": [].
- Se o tipo for "discursiva": localize a resposta manuscrita do aluno nas folhas de resposta e transcreva exatamente como está escrita, preservando quebras de linha.
  - Para itens (ex.: "3b"), transcreva apenas a parte da resposta daquele item.
  - Use [ILEGÍVEL] para trechos que não conseguir decifrar.
  - Não corrija ortografia. Não resolva a questão.
  - Se a resposta estiver em branco, retorne "".

Retorne APENAS JSON válido (sem markdown, sem code fences), no formato:
{
  "respostas": [
    {"id": "1", "tipo": "multipla_escolha", "letra": "a"},
    {"id": "2", "tipo": "discursiva", "transcricao": "..."},
    {"id": "3a", "tipo": "discursiva", "transcricao": "..."},
    {"id": "3b", "tipo": "multipla_escolha", "letra": "c"},
    {"id": "4", "tipo": "multipla_escolha", "letras": ["a", "d"]}
  ]
}
"""


_MC_OPTION_LINE_RE = re.compile(r"^\s*([A-Za-z])\s*[\)\.\-:]\s*(.*\S)\s*$")


def _parse_mc_answer_key(answer_key: str) -> Tuple[str, List[Tuple[str, str]]]:
    """Lê o `answer_key` no formato `CORRETA:a\\nA) opt1\\nB) opt2` e retorna
    `(letra_correta_em_minusculo, [(letra, texto_opcao), ...])`."""
    correta = ""
    options: List[Tuple[str, str]] = []
    if not answer_key:
        return correta, options
    for line in answer_key.split("\n"):
        if line.strip().upper().startswith("CORRETA:"):
            correta = line.strip().split(":", 1)[1].strip().lower()
            continue
        m = _MC_OPTION_LINE_RE.match(line)
        if m:
            options.append((m.group(1).lower(), m.group(2)))
    return correta, options


def _is_mc_question(answer_key: Optional[str]) -> bool:
    """No banco, MC é codificado como `CORRETA:x` na primeira linha do `answer_key`."""
    if not answer_key:
        return False
    first = answer_key.split("\n", 1)[0].strip().upper()
    return first.startswith("CORRETA:")


def _correct_letters(correta: str) -> List[str]:
    """Conjunto de letras corretas a partir do campo `CORRETA`. Resposta única
    vem como `'a'`; múltiplas respostas (checkbox) vêm como `'a,c'`."""
    return [p.strip().lower() for p in (correta or "").split(",") if p.strip()]


def _mc_fraction(certas: set, marcadas: set) -> float:
    """Fração [0, 1] da nota de uma questão objetiva por crédito parcial:
    `(corretas marcadas − marcações erradas) / total de corretas`, limitada a
    [0, 1]. Resposta única vira tudo-ou-nada (1 correta): marcou a certa → 1.0;
    marcou errada ou em branco → 0.0."""
    total = len(certas) or 1
    return min(1.0, max(0.0, (len(marcadas & certas) - len(marcadas - certas)) / total))

async def _download_storage_object(storage_path: str) -> bytes:
    """Baixa um objeto do Supabase Storage usando a service role key. O
    `storage_path` deve estar no formato `{bucket}/{path/dentro/do/bucket}`."""
    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not supabase_url or not service_key:
        raise RuntimeError("SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.")

    if "/" not in storage_path:
        raise ValueError(f"storage_path inválido: '{storage_path}'")

    url = f"{supabase_url}/storage/v1/object/{storage_path}"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    async with httpx.AsyncClient(timeout=120, follow_redirects=False) as http:
        r = await http.get(url, headers=headers)
        r.raise_for_status()
        return r.content


async def _fetch_current_gabaritos(id_questoes: List[str]) -> Dict[str, Dict[str, Any]]:
    """Busca o gabarito ATUAL (answer_key + answer_key_image_url) de cada questão
    no Supabase, por id. Garante que a correção use a resolução/gabarito mais
    recente do professor — e não o snapshot congelado no payload do escaneamento.
    Retorna {id_questao: {"gabarito": str|None, "answer_key_image_url": str|None}}.
    Falha de rede é tolerada (retorna {} → mantém o snapshot do payload)."""
    ids = [str(i) for i in id_questoes if i]
    if not ids:
        return {}
    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not supabase_url or not service_key:
        return {}
    in_list = ",".join(ids)
    url = f"{supabase_url}/rest/v1/exam_questions?id=in.({in_list})&select=id,answer_key,answer_key_image_url"
    headers = {"apikey": service_key, "Authorization": f"Bearer {service_key}"}
    try:
        async with httpx.AsyncClient(timeout=30) as http:
            r = await http.get(url, headers=headers)
            r.raise_for_status()
            rows = r.json()
    except Exception as exc:
        logger.warning("Não foi possível atualizar gabaritos do Supabase: %s", exc)
        return {}
    return {
        str(row["id"]): {
            "gabarito": row.get("answer_key"),
            "answer_key_image_url": row.get("answer_key_image_url"),
        }
        for row in rows
    }


def _pdf_bytes_to_images(pdf_bytes: bytes, scale: float = 3.0) -> List[Image.Image]:
    """Renderiza todas as páginas de um PDF (em memória) como imagens PIL,
    já com realce (autocontrast + contraste + nitidez) aplicado."""
    pdf = pdfium.PdfDocument(pdf_bytes)
    imgs: List[Image.Image] = []
    try:
        for page in pdf:
            img = page.render(scale=scale).to_pil()
            imgs.append(_enhance_for_ocr(img))
    finally:
        pdf.close()
    return imgs


def _extract_answers_with_vision(
    images: List[Image.Image],
    questoes: List[Dict[str, Any]],
    model: str = "gpt-5.2",
) -> Dict[str, Dict[str, Any]]:
    """Chamada única à IA para extrair MC + transcrições discursivas.

    Cada questão/item tem um `id_display` string (ex.: "1", "3a"). Retorna
    `{id_display: {"tipo": ..., "letra": "..."} | {"tipo": ..., "transcricao": "..."}}`.
    """
    # Monta a lista de questões em formato compacto para o prompt
    lista_para_prompt: List[Dict[str, Any]] = []
    for q in questoes:
        item: Dict[str, Any] = {"id": q["id_display"], "tipo": q["tipo"]}
        if q["tipo"] == "multipla_escolha":
            item["opcoes"] = [{"letra": l, "texto": t} for l, t in q.get("opcoes", [])]
            item["multi"] = bool(q.get("multi"))
        lista_para_prompt.append(item)

    content: List[Dict[str, Any]] = [
        {
            "type": "input_text",
            "text": (
                "Lista de questões da prova (JSON):\n"
                f"{json.dumps(lista_para_prompt, ensure_ascii=False)}\n\n"
                "Páginas escaneadas a seguir, em ordem."
            ),
        }
    ]
    for idx, img in enumerate(images):
        content.append({"type": "input_text", "text": f"Página {idx + 1}:"})
        content.append({"type": "input_image", "image_url": _pil_to_data_url(img)})

    resp = client.responses.create(
        model=model,
        instructions=PHYSICAL_EXTRACT_INSTRUCTIONS,
        input=[{"role": "user", "content": content}],
    )
    raw = (resp.output_text or "").strip()
    logger.info(
        "PHYSICAL_EXTRACT raw response (%d chars, %d pages, %d questões): %s",
        len(raw), len(images), len(lista_para_prompt), raw[:2000],
    )
    if raw.startswith("```"):
        raw = raw.split("\n", 1)[-1]
    if raw.endswith("```"):
        raw = raw[:-3].strip()

    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        logger.error("IA retornou JSON inválido na extração física: %s", raw[:500])
        raise ValueError("Resposta da IA não é JSON válido.") from exc

    out: Dict[str, Dict[str, Any]] = {}
    for r in data.get("respostas", []):
        # `id` é a chave nova (string, ex. "3a"); aceita `numero` legado como fallback.
        rid = r.get("id")
        if rid is None:
            rid = r.get("numero")
        rid = str(rid).strip() if rid is not None else ""
        if rid:
            out[rid] = r
    logger.info(
        "PHYSICAL_EXTRACT parsed: %d respostas, transcrições não vazias: %d",
        len(out),
        sum(1 for r in out.values() if r.get("tipo") == "discursiva" and str(r.get("transcricao") or "").strip()),
    )
    return out


async def interpretar_prova_fisica(payload: Dict[str, Any]) -> Dict[str, Any]:
    """FASE 1 — apenas LEITURA/INTERPRETAÇÃO de uma prova física já separada por aluno.

    Baixa o PDF do aluno, roda a Vision API e devolve um `result_json` com a
    TRANSCRIÇÃO das discursivas e a MARCAÇÃO detectada nas objetivas — SEM nota.
    Depois da conferência, "Seguir para correção" chama `preparar_correcao_manual`
    (objetivas com auto-nota determinística; discursivas sem nota) e o PROFESSOR
    corrige questão a questão com nota + parecer. Formato com `nota_ia=None` e
    `final.nota_final=None`.
    """
    id_prova = payload["id_prova"]
    id_aluno = payload["id_aluno"]
    nome_aluno = payload["nome_aluno"]
    turma = payload["turma"]

    storage_path = payload.get("scan_storage_path") or ""
    if not storage_path:
        raise ValueError("payload sem 'scan_storage_path'.")

    # 1. Baixa e renderiza o PDF do aluno
    pdf_bytes = await _download_storage_object(storage_path)
    images = await asyncio.to_thread(_pdf_bytes_to_images, pdf_bytes)
    if not images:
        raise ValueError("PDF do aluno está vazio.")

    # 2. Prepara lista normalizada de questões para o prompt da IA. O gabarito é
    #    usado só para inferir tipo/opções — a LEITURA não depende dele (o gabarito
    #    atualizado entra na fase de correção).
    questoes_payload = payload.get("questoes") or []
    if not questoes_payload:
        raise ValueError("payload sem 'questoes'.")

    questoes_norm: List[Dict[str, Any]] = []
    for q in questoes_payload:
        tipo = q.get("tipo_questao")
        if not tipo:
            tipo = "multipla_escolha" if _is_mc_question(q.get("gabarito")) else "discursiva"
        opcoes: List[Tuple[str, str]] = []
        multi = False
        if tipo == "multipla_escolha":
            correta_raw, opcoes = _parse_mc_answer_key(q.get("gabarito") or "")
            multi = len(_correct_letters(correta_raw)) > 1
        try:
            numero = int(q.get("numero"))
        except (TypeError, ValueError):
            # Sem `numero` confiável, usa a posição (1-based) — mesmo número usado na impressão
            numero = len(questoes_norm) + 1
        item_label = (q.get("item_label") or "").strip()
        # `id_display` casa com o que a IA recebe e devolve: "1" (simples) ou "3a" (item).
        id_display = f"{numero}{item_label}" if item_label else str(numero)
        questoes_norm.append({
            "id_display": id_display,
            "numero": numero,
            "item_label": item_label,
            "group_context": q.get("group_context") or "",
            "tipo": tipo,
            "opcoes": opcoes,
            "multi": multi,
            "_original": q,
        })

    # 3. Chamada única à Vision API para extrair MC + transcrições
    try:
        extracted = await asyncio.to_thread(
            _extract_answers_with_vision,
            images,
            questoes_norm,
        )
    except Exception:
        logger.exception("Falha ao ler a prova física do aluno %s", id_aluno)
        raise

    # 4. Monta a INTERPRETAÇÃO por questão (SEM nota — a correção vem depois).
    questoes_interp_out: List[Dict[str, Any]] = []
    for qn in questoes_norm:
        q = qn["_original"]
        numero = qn["numero"]
        item_label = qn["item_label"]
        group_context = qn["group_context"]
        tipo = qn["tipo"]
        valor_max = float(q["valor_maximo"])
        extr = extracted.get(qn["id_display"], {})

        if tipo == "multipla_escolha":
            certas = set(_correct_letters(_parse_mc_answer_key(q.get("gabarito") or "")[0]))
            multi = bool(qn.get("multi")) or len(certas) > 1
            if multi:
                marcadas_raw = extr.get("letras")
                if marcadas_raw is None and extr.get("letra"):
                    marcadas_raw = [extr.get("letra")]
                marcadas = {str(x).strip().lower() for x in (marcadas_raw or []) if str(x).strip()}
            else:
                letra_aluno = str(extr.get("letra", "") or "").strip().lower()
                marcadas = {letra_aluno} if letra_aluno else set()
            marcadas_str = ",".join(sorted(marcadas)) if marcadas else ""
            ia = {
                "nota_ia": None,
                "transcricao": f"Marcação detectada: {marcadas_str or '(em branco)'}",
                "letras_detectadas": sorted(marcadas),
                "precisao_leitura": 1.0 if marcadas else 0.5,
                "erros": [],
                "recomendacoes": [],
                "justificativa_correcao": "",
                "modelo_ia": "vision_extract",
                "versao_prompt": "interpret_v1",
                "editado_por_professor": False,
                "gerado_em": datetime.utcnow().isoformat(),
            }
            needs = not marcadas
            tipo_out = "multipla_escolha"
        else:
            transcricao = str(extr.get("transcricao", "") or "").strip()
            precisao = _estimate_precision(transcricao) if transcricao else 0.0
            ia = {
                "nota_ia": None,
                "transcricao": transcricao,
                "precisao_leitura": precisao,
                "erros": [],
                "recomendacoes": [],
                "justificativa_correcao": "",
                "metodo_alternativo": False,
                "confianca": None,
                "modelo_ia": "vision_extract",
                "versao_prompt": "interpret_v1",
                "editado_por_professor": False,
                "gerado_em": datetime.utcnow().isoformat(),
            }
            needs = (precisao < 0.75) or ("[ILEGÍVEL]" in transcricao.upper()) or (not transcricao)
            tipo_out = "discursiva"

        questoes_interp_out.append({
            "id_questao": q["id_questao"],
            "numero": numero,
            "item_label": item_label or None,
            "group_context": group_context or None,
            "enunciado": q["enunciado"],
            "enunciado_imagens": q.get("enunciado_imagens", []),
            "gabarito": q.get("gabarito") or None,
            "gabarito_imagem": q.get("answer_key_image_url") or None,
            "resposta_pdf_url": None,
            "valor_maximo": valor_max,
            "id_disciplina": q["id_disciplina"],
            "tipo_questao": tipo_out,
            "ia": ia,
            "final": {
                "nota_final": None,
                "feedback_professor": None,
                "ajustada": False,
                "revisor_id": None,
                "revisado_em": None,
            },
            "needs_human_review": needs,
        })

    return {
        "id_prova": id_prova,
        "id_aluno": id_aluno,
        "nome_aluno": nome_aluno,
        "turma": turma,
        "questoes": questoes_interp_out,
        "id_escola": payload["id_escola"],
        "nome_escola": payload.get("nome_escola"),
        "id_professor": payload["id_professor"],
        "nome_professor": payload.get("nome_professor"),
        "tipo": "prova_fisica",
    }


def _fusao_preservada(final_prev: Dict[str, Any]) -> Dict[str, Any]:
    """Campos da fusão (parecer do professor + parecer da IA) que precisam
    sobreviver a um reprocessamento — `preparar_correcao_manual` reconstrói
    cada questão do zero e apagaria o que não for recopiado."""
    return {
        k: final_prev[k]
        for k in ("parecer_fusao", "fusao_gerado_em", "fusao_versao_prompt")
        if final_prev.get(k) is not None
    }


async def preparar_correcao_manual(
    payload: Dict[str, Any],
    interpretacao: Dict[str, Any],
    fresh_gabaritos: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Materializa a CORREÇÃO MANUAL a partir da interpretação conferida pelo
    professor. Objetivas ganham auto-nota determinística por crédito parcial
    (`_mc_fraction`, sem IA) já pré-preenchida em `final.nota_final`; discursivas
    ficam SEM nota — o professor dá nota + parecer questão a questão. Nenhuma
    chamada de LLM acontece aqui. `fresh_gabaritos` permite reusar uma única
    busca de gabaritos para todos os alunos da aplicação (mesmo template)."""
    questoes_interp = interpretacao.get("questoes") or []
    if not questoes_interp:
        raise ValueError("interpretação sem 'questoes' para preparar a correção.")

    fresh = fresh_gabaritos
    if fresh is None:
        fresh = await _fetch_current_gabaritos([q.get("id_questao") for q in questoes_interp])

    questoes_out: List[Dict[str, Any]] = []
    for q in questoes_interp:
        # Gabarito ATUAL do Supabase vence o snapshot congelado no payload.
        gabarito = q.get("gabarito") or ""
        answer_key_image_url = q.get("gabarito_imagem")
        cur = fresh.get(str(q.get("id_questao"))) if fresh else None
        if cur:
            if cur.get("gabarito") is not None:
                gabarito = cur["gabarito"]
            answer_key_image_url = cur.get("answer_key_image_url")

        tipo = q.get("tipo_questao") or ("multipla_escolha" if _is_mc_question(gabarito) else "discursiva")
        try:
            numero = int(q.get("numero"))
        except (TypeError, ValueError):
            numero = len(questoes_out) + 1
        item_label = (q.get("item_label") or "").strip()
        valor_max = float(q.get("valor_maximo") or 0)
        ia_prev = q.get("ia") or {}
        final_prev = q.get("final") or {}

        base = {
            "id_questao": q.get("id_questao"),
            "numero": numero,
            "item_label": item_label or None,
            "group_context": q.get("group_context") or None,
            "enunciado": q.get("enunciado") or "",
            "enunciado_imagens": q.get("enunciado_imagens", []),
            "gabarito": gabarito or None,
            "gabarito_imagem": answer_key_image_url or None,
            "resposta_pdf_url": None,
            "valor_maximo": valor_max,
            "id_disciplina": q.get("id_disciplina"),
        }
        # A questão é reconstruída do zero aqui: o parecer da IA sobre a
        # resolução precisa ser recopiado ou some num reprocessamento.
        if q.get("parecer_ia"):
            base["parecer_ia"] = q["parecer_ia"]

        if tipo == "multipla_escolha":
            correta_raw, _ = _parse_mc_answer_key(gabarito)
            certas = set(_correct_letters(correta_raw))
            marcadas = {
                str(x).strip().lower()
                for x in (ia_prev.get("letras_detectadas") or [])
                if str(x).strip()
            }
            frac = _mc_fraction(certas, marcadas)
            nota = round(valor_max * frac, 2)
            marcadas_str = ",".join(sorted(marcadas)) if marcadas else ""
            certas_str = ",".join(sorted(certas))
            if not marcadas:
                justificativa = "Nenhuma alternativa identificada na prova escaneada (em branco ou rasurada)."
            elif frac >= 1.0:
                justificativa = f"Questão objetiva — acertou. Gabarito: {certas_str}."
            elif frac <= 0.0:
                justificativa = f"Questão objetiva — errou. Marcou '{marcadas_str}', correta(s): '{certas_str}'."
            else:
                justificativa = (
                    f"Questão objetiva — acerto parcial. Marcou '{marcadas_str}', "
                    f"correta(s): '{certas_str}'."
                )
            ia = {
                "nota_ia": nota,  # nota automática da objetiva (determinística, referência)
                "transcricao": f"Marcação detectada: {marcadas_str or '(em branco)'}",
                "letras_detectadas": sorted(marcadas),
                "precisao_leitura": ia_prev.get("precisao_leitura", 1.0 if marcadas else 0.5),
                "erros": [],
                "recomendacoes": [],
                "justificativa_correcao": justificativa,
                "modelo_ia": "vision_extract+correcao_automatica",
                "versao_prompt": "mc_manual_v1",
                "editado_por_professor": ia_prev.get("editado_por_professor", False),
                "gerado_em": datetime.utcnow().isoformat(),
            }
            final = {
                "nota_final": nota,  # pré-preenchida; o professor pode ajustar
                "parecer": final_prev.get("parecer"),
                "feedback_professor": final_prev.get("feedback_professor"),
                "ajustada": False,
                "revisor_id": None,
                "revisado_em": None,
                **_fusao_preservada(final_prev),
            }
            questoes_out.append({
                **base,
                "tipo_questao": "multipla_escolha",
                "ia": ia,
                "final": final,
                "needs_human_review": not marcadas,
            })
        else:
            transcricao = str(ia_prev.get("transcricao", "") or "").strip()
            precisao = ia_prev.get("precisao_leitura")
            if precisao is None:
                precisao = _estimate_precision(transcricao) if transcricao else 0.0
            ia = {
                "nota_ia": None,
                "transcricao": transcricao,
                "precisao_leitura": precisao,
                "erros": [],
                "recomendacoes": [],
                "justificativa_correcao": "",
                "modelo_ia": ia_prev.get("modelo_ia") or "vision_extract",
                "versao_prompt": "manual_v1",
                "editado_por_professor": ia_prev.get("editado_por_professor", False),
                "gerado_em": datetime.utcnow().isoformat(),
            }
            final = {
                "nota_final": final_prev.get("nota_final"),
                "parecer": final_prev.get("parecer"),
                "feedback_professor": final_prev.get("feedback_professor"),
                "ajustada": bool(final_prev.get("ajustada", False)),
                "revisor_id": final_prev.get("revisor_id"),
                "revisado_em": final_prev.get("revisado_em"),
                **_fusao_preservada(final_prev),
            }
            needs = (precisao < 0.75) or ("[ILEGÍVEL]" in transcricao.upper()) or (not transcricao)
            questoes_out.append({
                **base,
                "tipo_questao": "discursiva",
                "ia": ia,
                "final": final,
                "needs_human_review": needs,
            })

    return {
        "id_prova": payload["id_prova"],
        "id_aluno": payload["id_aluno"],
        "nome_aluno": payload["nome_aluno"],
        "turma": payload["turma"],
        "questoes": questoes_out,
        "id_escola": payload["id_escola"],
        "nome_escola": payload.get("nome_escola"),
        "id_professor": payload["id_professor"],
        "nome_professor": payload.get("nome_professor"),
        "tipo": "prova_fisica",
    }
