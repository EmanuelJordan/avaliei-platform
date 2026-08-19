"""Insights por avaliação, por aluno e por turma a partir dos PARECERES.

A IA não corrige provas: o professor dá nota + parecer por questão, uma análise
da IA sobre a resolução transcrita é FUNDIDA a esse parecer (ver
`pipeline/parecer_ia.py`), e este módulo agrega os textos fundidos em insights
pedagógicos. A parte QUANTITATIVA (médias, distribuição, desempenho por
questão, evolução) é calculada em Python — determinística e barata; o LLM gera
só o QUALITATIVO (erros recorrentes, alunos em atenção, recomendações,
tópicos), analisando EXCLUSIVAMENTE os textos dos pareceres.

Três escopos:
  - avaliação (`gerar_insight_avaliacao`) — uma prova de uma turma;
  - aluno (`gerar_insight_aluno`) — saúde acadêmica individual, todas as provas
    do ano naquela turma+disciplina; é o que alimenta os gráficos do aluno;
  - turma (`gerar_insight_consolidado`) — o consolidado, que agrega os insights
    por avaliação e REPRESENTA cada aluno através dos insights individuais.

Entrada canônica: linhas de `question_reviews` (Supabase), uma por
questão × aluno: {exam_question_id, student_id, nota, valor_maximo,
question_number, item_label, tipo_questao, parecer, parecer_ia, parecer_fusao,
finalizado}.
"""

from __future__ import annotations

import json
import logging
import os
import statistics
from typing import Any, Dict, List, Optional

from openai import OpenAI

logger = logging.getLogger(__name__)

client = OpenAI()

INSIGHT_PROMPT_VERSION = "insights_v2"
MODEL_DEFAULT = os.getenv("OPENAI_MODEL", "gpt-5.2")

_MAX_PARECER_CHARS = 500
_MAX_ENUNCIADO_CHARS = 200

_FAIXAS = ("0–2", "2–4", "4–6", "6–8", "8–10")


def _label_questao(review: Dict[str, Any]) -> str:
    numero = review.get("question_number")
    item = (review.get("item_label") or "").strip()
    base = str(numero) if numero is not None else str(review.get("exam_question_id"))
    return f"{base}{item}" if item else base


def _truncar(texto: Optional[str], limite: int) -> str:
    t = (texto or "").strip()
    if len(t) <= limite:
        return t
    return t[:limite] + "…"


def _parecer_efetivo(review: Dict[str, Any]) -> str:
    """O parecer que alimenta os insights: a FUSÃO (professor + análise da IA)
    quando existe, senão o parecer do professor. A fusão pode faltar em provas
    corrigidas antes desta esteira ou quando o job de fusão falhou."""
    fusao = (review.get("parecer_fusao") or "").strip()
    return fusao or (review.get("parecer") or "")


def calcular_metricas(reviews: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Métricas determinísticas da avaliação a partir das linhas de
    `question_reviews`. Notas ausentes contam como 0."""
    por_aluno: Dict[str, Dict[str, float]] = {}
    por_questao: Dict[str, Dict[str, Any]] = {}

    for r in reviews:
        aluno = str(r.get("student_id"))
        nota = float(r.get("nota") or 0)
        valor = float(r.get("valor_maximo") or 0)
        acc = por_aluno.setdefault(aluno, {"total": 0.0, "max": 0.0})
        acc["total"] += nota
        acc["max"] += valor

        label = _label_questao(r)
        q = por_questao.setdefault(label, {
            "questao": label,
            "exam_question_id": r.get("exam_question_id"),
            "numero": r.get("question_number"),
            "item_label": r.get("item_label"),
            "tipo_questao": r.get("tipo_questao"),
            "valor_maximo": valor,
            "_soma_notas": 0.0,
            "_n": 0,
        })
        q["_soma_notas"] += nota
        q["_n"] += 1

    totais = [a["total"] for a in por_aluno.values()]
    max_total = max((a["max"] for a in por_aluno.values()), default=0.0)

    distribuicao = [{"faixa": f, "alunos": 0} for f in _FAIXAS]
    for a in por_aluno.values():
        nota10 = (a["total"] / a["max"] * 10) if a["max"] > 0 else 0.0
        idx = min(int(nota10 // 2), len(_FAIXAS) - 1)
        distribuicao[idx]["alunos"] += 1

    desempenho: List[Dict[str, Any]] = []
    for q in por_questao.values():
        n = q.pop("_n")
        soma = q.pop("_soma_notas")
        q["nota_media"] = round(soma / n, 2) if n else 0.0
        q["pct_medio"] = (
            round(soma / (q["valor_maximo"] * n), 4) if n and q["valor_maximo"] > 0 else 0.0
        )
        desempenho.append(q)
    desempenho.sort(key=lambda q: (q.get("numero") or 0, q.get("item_label") or ""))

    media = round(statistics.mean(totais), 2) if totais else 0.0
    return {
        "total_alunos": len(por_aluno),
        "media": media,
        "mediana": round(statistics.median(totais), 2) if totais else 0.0,
        "max_total": round(max_total, 2),
        "media_pct": round(media / max_total, 4) if max_total > 0 else 0.0,
        "distribuicao": distribuicao,
        "desempenho_por_questao": desempenho,
    }


def montar_input_avaliacao(
    meta: Dict[str, Any],
    reviews: List[Dict[str, Any]],
    questoes_meta: Optional[Dict[str, Dict[str, Any]]] = None,
    student_names: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Agrupa os pareceres por questão (+ visão resumida por aluno) no formato
    compacto que vai no prompt. `questoes_meta` (opcional) mapeia
    exam_question_id → {"enunciado": ...} para dar contexto ao LLM."""
    names = student_names or {}
    metricas = calcular_metricas(reviews)
    pct_por_questao = {q["questao"]: q["pct_medio"] for q in metricas["desempenho_por_questao"]}

    # Rótulos únicos por ALUNO (student_id): homônimos — ou dois alunos sem nome,
    # ambos "Aluno" — não podem ser fundidos no input do LLM.
    ids_unicos = sorted({str(r.get("student_id")) for r in reviews})
    rotulos: Dict[str, str] = {}
    vistos_nomes: Dict[str, int] = {}
    for aid in ids_unicos:
        nome = names.get(aid, aid)
        vistos_nomes[nome] = vistos_nomes.get(nome, 0) + 1
        rotulos[aid] = nome if vistos_nomes[nome] == 1 else f"{nome} ({vistos_nomes[nome]})"

    por_questao: Dict[str, Dict[str, Any]] = {}
    por_aluno: Dict[str, Dict[str, Any]] = {}
    for r in reviews:
        label = _label_questao(r)
        aluno_id = str(r.get("student_id"))
        aluno_nome = rotulos.get(aluno_id, aluno_id)
        nota = float(r.get("nota") or 0)
        valor = float(r.get("valor_maximo") or 0)

        q = por_questao.setdefault(label, {
            "questao": label,
            "tipo_questao": r.get("tipo_questao"),
            "valor_maximo": valor,
            "pct_acerto": pct_por_questao.get(label, 0.0),
            "pareceres": [],
        })
        if questoes_meta:
            enunciado = (questoes_meta.get(str(r.get("exam_question_id"))) or {}).get("enunciado")
            if enunciado and "enunciado" not in q:
                q["enunciado"] = _truncar(enunciado, _MAX_ENUNCIADO_CHARS)
        q["pareceres"].append({
            "aluno": aluno_nome,
            "nota": nota,
            "parecer": _truncar(_parecer_efetivo(r), _MAX_PARECER_CHARS),
        })

        a = por_aluno.setdefault(aluno_nome, {"aluno": aluno_nome, "nota_total": 0.0, "questoes_zeradas": 0})
        a["nota_total"] = round(a["nota_total"] + nota, 2)
        if nota <= 0:
            a["questoes_zeradas"] += 1

    # Compacta pareceres idênticos (comum nas objetivas) para economizar tokens.
    for q in por_questao.values():
        vistos: Dict[Any, Dict[str, Any]] = {}
        compactos: List[Dict[str, Any]] = []
        for p in q["pareceres"]:
            chave = (p["nota"], p["parecer"])
            if chave in vistos:
                agrupado = vistos[chave]
                agrupado["alunos_count"] += 1
                agrupado["alunos"].append(p["aluno"])
            else:
                agrupado = {**p, "alunos_count": 1, "alunos": [p["aluno"]]}
                vistos[chave] = agrupado
                compactos.append(agrupado)
        q["pareceres"] = [
            (p if p["alunos_count"] > 1 else {"aluno": p["aluno"], "nota": p["nota"], "parecer": p["parecer"]})
            for p in compactos
        ]

    questoes = sorted(por_questao.values(), key=lambda q: q["questao"])
    alunos = sorted(por_aluno.values(), key=lambda a: a["aluno"].lower())

    return {
        "avaliacao": meta.get("exam_title") or "Avaliação",
        "turma": meta.get("class_name"),
        "disciplina": meta.get("subject_name"),
        "questoes": questoes,
        "alunos": alunos,
    }


INSIGHT_SYSTEM_V1 = """Você é um analista pedagógico. Você recebe os PARECERES PEDAGÓGICOS de cada questão de cada aluno de uma avaliação — textos escritos pelo professor e enriquecidos por uma análise da resolução transcrita do aluno. Você NÃO recebe as resoluções em si. Todo o seu diagnóstico deve se basear exclusivamente nos pareceres, notas e percentuais fornecidos; NUNCA invente fatos que não estejam neles.

Sua missão: dar ao professor um raio-x minucioso dos erros da turma para ele corrigir rumos mais rápido.

Analise os pareceres e produza SOMENTE um objeto JSON (sem markdown, sem comentários) com este contrato:
{
  "resumo_executivo": "2 a 4 frases objetivas sobre o estado da turma nesta avaliação",
  "erros_recorrentes": [
    {"titulo": "nome curto do padrão de erro", "descricao": "o que é e por que acontece, segundo os pareceres", "frequencia": <int, nº de ocorrências nos pareceres>, "alunos_afetados": [{"student_id": "...", "nome": "..."}], "questoes": ["3", "5a"], "exemplos_pareceres": ["trecho literal de um parecer"], "severidade": "alta" | "media" | "baixa"}
  ],
  "alunos_atencao": [
    {"student_id": "...", "nome": "...", "motivo": "por que precisa de atenção, com base nos pareceres", "questoes_criticas": ["3"], "nota_total": <float>}
  ],
  "destaques_positivos": [{"titulo": "...", "descricao": "..."}],
  "recomendacoes": [
    {"titulo": "ação pedagógica concreta", "descricao": "como aplicar em sala", "prioridade": <int, 1 = mais urgente>, "erros_relacionados": ["titulo de erro_recorrente"]}
  ],
  "topicos": [{"topico": "tema/habilidade", "desempenho": <float 0-1>, "evidencia": "de onde veio essa leitura"}]
}

Regras:
- Agrupe pareceres que descrevem o MESMO erro em um único erro_recorrente, com frequencia agregada.
- Cite alunos apenas quando os pareceres os identificarem; use os nomes/ids fornecidos.
- exemplos_pareceres devem ser trechos LITERAIS dos pareceres.
- Ordene erros_recorrentes por frequência × severidade (mais grave primeiro) e recomendacoes por prioridade.
- Se não houver evidência suficiente para uma seção, devolva a lista vazia — não invente."""


INSIGHT_ALUNO_SYSTEM_V1 = """Você é um analista pedagógico. Você recebe os PARECERES PEDAGÓGICOS de TODAS as questões de TODAS as avaliações de UM aluno em uma disciplina ao longo do período, com as notas e percentuais de cada questão.

Sua missão: produzir a SAÚDE ACADÊMICA desse aluno — o que ele domina, o que precisa recuperar, e como estudar. O texto será lido pelo próprio aluno: seja direto, construtivo e específico, nunca desmotivador.

Produza SOMENTE um objeto JSON (sem markdown, sem comentários) com este contrato:
{
  "resumo": "2 a 4 frases sobre a trajetória do aluno no período, dirigidas a ele",
  "topicos": [{"topico": "tema ou habilidade", "desempenho": <float 0-1>, "evidencia": "de onde veio essa leitura"}],
  "pontos_fortes": ["frase curta sobre o que o aluno domina"],
  "necessidades": ["frase curta sobre o que precisa recuperar"],
  "recomendacoes_estudo": [{"titulo": "ação de estudo concreta", "descricao": "como fazer na prática"}]
}

Regras:
- Agrupe as questões por TEMA/HABILIDADE para montar `topicos`. Devolva PELO MENOS 3 tópicos sempre que houver material suficiente — menos que isso deixa o gráfico do aluno vazio.
- `desempenho` deve refletir as notas e percentuais daquele tema, não impressão subjetiva.
- Baseie-se apenas nos pareceres e números fornecidos; nunca invente.
- Se faltar evidência para uma seção, devolva a lista vazia."""


def calcular_metricas_aluno(
    reviews: List[Dict[str, Any]],
    apps_meta: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Métricas determinísticas de UM aluno a partir das suas linhas de
    `question_reviews`, agrupadas por avaliação. `apps_meta` mapeia
    exam_application_id → {"exam_title", "applied_at"} para rotular e ORDENAR a
    evolução no tempo (a ordem é o que dá sentido ao gráfico)."""
    meta = apps_meta or {}
    por_app: Dict[str, Dict[str, Any]] = {}

    for r in reviews:
        app_id = str(r.get("exam_application_id") or "")
        nota = float(r.get("nota") or 0)
        valor = float(r.get("valor_maximo") or 0)
        info = meta.get(app_id) or {}
        acc = por_app.setdefault(app_id, {
            "exam_application_id": app_id,
            "exam_title": info.get("exam_title") or "Avaliação",
            "aplicada_em": info.get("applied_at"),
            "nota_total": 0.0,
            "max_total": 0.0,
            "questoes": 0,
        })
        acc["nota_total"] += nota
        acc["max_total"] += valor
        acc["questoes"] += 1

    # Sem data de aplicação a prova vai para o fim, preservando ordem estável.
    evolucao = sorted(
        por_app.values(),
        key=lambda a: (a.get("aplicada_em") is None, a.get("aplicada_em") or "", a["exam_title"]),
    )
    for e in evolucao:
        e["nota_total"] = round(e["nota_total"], 2)
        e["max_total"] = round(e["max_total"], 2)
        e["pct"] = round(e["nota_total"] / e["max_total"], 4) if e["max_total"] > 0 else 0.0

    total_nota = sum(e["nota_total"] for e in evolucao)
    total_max = sum(e["max_total"] for e in evolucao)
    medias = [e["nota_total"] for e in evolucao]

    return {
        "total_avaliacoes": len(evolucao),
        "questoes_avaliadas": len(reviews),
        "media": round(statistics.mean(medias), 2) if medias else 0.0,
        "media_pct": round(total_nota / total_max, 4) if total_max > 0 else 0.0,
        "evolucao": evolucao,
    }


def montar_input_aluno(
    meta: Dict[str, Any],
    reviews: List[Dict[str, Any]],
    apps_meta: Optional[Dict[str, Dict[str, Any]]] = None,
    questoes_meta: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Agrupa os pareceres do aluno por avaliação, no formato compacto do prompt."""
    metricas = calcular_metricas_aluno(reviews, apps_meta)
    ordem = {e["exam_application_id"]: i for i, e in enumerate(metricas["evolucao"])}

    por_app: Dict[str, Dict[str, Any]] = {}
    for r in reviews:
        app_id = str(r.get("exam_application_id") or "")
        info = (apps_meta or {}).get(app_id) or {}
        bloco = por_app.setdefault(app_id, {
            "avaliacao": info.get("exam_title") or "Avaliação",
            "aplicada_em": info.get("applied_at"),
            "questoes": [],
        })
        nota = float(r.get("nota") or 0)
        valor = float(r.get("valor_maximo") or 0)
        item: Dict[str, Any] = {
            "questao": _label_questao(r),
            "tipo_questao": r.get("tipo_questao"),
            "nota": nota,
            "valor_maximo": valor,
            "pct": round(nota / valor, 4) if valor > 0 else 0.0,
            "parecer": _truncar(_parecer_efetivo(r), _MAX_PARECER_CHARS),
        }
        if questoes_meta:
            enunciado = (questoes_meta.get(str(r.get("exam_question_id"))) or {}).get("enunciado")
            if enunciado:
                item["enunciado"] = _truncar(enunciado, _MAX_ENUNCIADO_CHARS)
        bloco["questoes"].append(item)

    avaliacoes = sorted(por_app.items(), key=lambda kv: ordem.get(kv[0], 999))
    return {
        "aluno": meta.get("student_name") or "Aluno",
        "turma": meta.get("class_name"),
        "disciplina": meta.get("subject_name"),
        "media_geral_pct": metricas["media_pct"],
        "avaliacoes": [v for _, v in avaliacoes],
    }


def _normalizar_insight_aluno(out: Dict[str, Any]) -> Dict[str, Any]:
    """Defaults seguros para o contrato do insight do aluno — o frontend acessa
    esses campos sem guardas, e `desempenho` alimenta um eixo 0–10."""
    norm: Dict[str, Any] = {"resumo": str(out.get("resumo", "") or "")}

    topicos = []
    for t in out.get("topicos") if isinstance(out.get("topicos"), list) else []:
        if not isinstance(t, dict) or not (t.get("topico") or "").strip():
            continue
        try:
            desempenho = float(t.get("desempenho"))
        except (TypeError, ValueError):
            desempenho = 0.0
        topicos.append({
            "topico": str(t["topico"]).strip(),
            "desempenho": max(0.0, min(1.0, desempenho)),
            "evidencia": str(t.get("evidencia") or ""),
        })
    norm["topicos"] = topicos

    for key in ("pontos_fortes", "necessidades"):
        val = out.get(key)
        norm[key] = [str(x).strip() for x in val if isinstance(x, str) and x.strip()] if isinstance(val, list) else []

    recs = out.get("recomendacoes_estudo")
    norm["recomendacoes_estudo"] = [
        {"titulo": str(r.get("titulo") or ""), "descricao": str(r.get("descricao") or "")}
        for r in (recs if isinstance(recs, list) else [])
        if isinstance(r, dict)
    ]
    return norm


def gerar_insight_aluno(
    meta: Dict[str, Any],
    reviews: List[Dict[str, Any]],
    apps_meta: Optional[Dict[str, Dict[str, Any]]] = None,
    questoes_meta: Optional[Dict[str, Dict[str, Any]]] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    """Saúde acadêmica de UM aluno: métricas em Python + qualitativo do LLM
    sobre os pareceres de todas as suas provas. Função síncrona — o chamador
    embrulha em asyncio.to_thread."""
    metricas = calcular_metricas_aluno(reviews, apps_meta)
    entrada = montar_input_aluno(meta, reviews, apps_meta, questoes_meta)
    qualitativo = _normalizar_insight_aluno(
        _chamar_llm(INSIGHT_ALUNO_SYSTEM_V1, entrada, model)
    )
    return {
        **qualitativo,
        "evolucao": metricas["evolucao"],
        "metricas": {
            "total_avaliacoes": metricas["total_avaliacoes"],
            "questoes_avaliadas": metricas["questoes_avaliadas"],
            "media": metricas["media"],
            "media_pct": metricas["media_pct"],
        },
        "escopo": "aluno",
        "versao_prompt": INSIGHT_PROMPT_VERSION,
    }


INSIGHT_CONSOLIDADO_SYSTEM_V1 = """Você é um analista pedagógico. Você recebe os INSIGHTS já gerados de várias avaliações de uma mesma turma/disciplina (cada um resumindo os pareceres do professor daquela prova) e, quando disponíveis, os INSIGHTS INDIVIDUAIS dos alunos dessa turma. Produza o CONSOLIDADO da turma.

O consolidado deve REPRESENTAR CADA ALUNO: quando a lista "alunos" vier preenchida, use-a como base para `alunos_atencao` (quem aparece com necessidades recorrentes), para `topicos` (agregando o domínio individual por tema) e para reforçar `erros_persistentes`. A turma é o conjunto dos seus alunos, não uma média abstrata.

Produza SOMENTE um objeto JSON (sem markdown) com este contrato:
{
  "resumo_executivo": "2 a 4 frases sobre a trajetória da turma no período",
  "erros_recorrentes": [ (mesmo formato dos insights por avaliação, agregando entre provas) ],
  "erros_persistentes": [
    {"titulo": "...", "avaliacoes": ["título das provas em que aparece"], "tendencia": "piorando" | "estavel" | "melhorando"}
  ],
  "alunos_atencao": [{"student_id": "...", "nome": "...", "motivo": "...", "questoes_criticas": [], "nota_total": null}],
  "destaques_positivos": [{"titulo": "...", "descricao": "..."}],
  "recomendacoes": [{"titulo": "...", "descricao": "...", "prioridade": <int>, "erros_relacionados": []}],
  "topicos": [{"topico": "...", "desempenho": <float 0-1>, "evidencia": "..."}]
}

Regras:
- Baseie-se apenas no material fornecido; não invente.
- erros_persistentes = padrões que aparecem em MAIS de uma avaliação.
- Se houver apenas uma avaliação, trate o consolidado como espelho dela (erros_persistentes = [])."""


def _parse_insight_json(raw: str) -> Dict[str, Any]:
    """Remove code fences e valida o JSON (inválido → ValueError, mesmo padrão
    do parser da leitura Vision)."""
    raw = (raw or "").strip()
    if raw.startswith("```"):
        raw = raw.split("\n", 1)[-1]
    if raw.endswith("```"):
        raw = raw[:-3].strip()
    try:
        out = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError("Resposta da IA de insights não é JSON válido.") from exc
    if not isinstance(out, dict):
        raise ValueError("Resposta da IA de insights não é um objeto JSON.")
    return out


_LISTAS_QUALITATIVAS = (
    "erros_recorrentes",
    "alunos_atencao",
    "destaques_positivos",
    "recomendacoes",
    "topicos",
)


def _lista(item: Dict[str, Any], key: str) -> None:
    if not isinstance(item.get(key), list):
        item[key] = []


def _normalizar_qualitativo(out: Dict[str, Any]) -> Dict[str, Any]:
    """Defaults seguros para o contrato: listas (de topo E internas de cada
    item) sempre presentes, severidade dentro do enum, prioridade inteira —
    o frontend acessa esses campos sem guardas."""
    norm: Dict[str, Any] = {
        "resumo_executivo": str(out.get("resumo_executivo", "") or ""),
    }
    for key in _LISTAS_QUALITATIVAS:
        val = out.get(key)
        norm[key] = [x for x in val if isinstance(x, dict)] if isinstance(val, list) else []
    for erro in norm["erros_recorrentes"]:
        if erro.get("severidade") not in ("alta", "media", "baixa"):
            erro["severidade"] = "media"
        for key in ("alunos_afetados", "questoes", "exemplos_pareceres"):
            _lista(erro, key)
    for rec in norm["recomendacoes"]:
        try:
            rec["prioridade"] = int(rec.get("prioridade") or 99)
        except (TypeError, ValueError):
            rec["prioridade"] = 99
        _lista(rec, "erros_relacionados")
    for aluno in norm["alunos_atencao"]:
        _lista(aluno, "questoes_criticas")
    if isinstance(out.get("erros_persistentes"), list):
        norm["erros_persistentes"] = [
            x for x in out["erros_persistentes"] if isinstance(x, dict)
        ]
        for e in norm["erros_persistentes"]:
            _lista(e, "avaliacoes")
    return norm


def _chamar_llm(system: str, user_payload: Dict[str, Any], model: Optional[str]) -> Dict[str, Any]:
    resp = client.responses.create(
        model=model or MODEL_DEFAULT,
        instructions=system,
        input=[{
            "role": "user",
            "content": [{
                "type": "input_text",
                "text": json.dumps(user_payload, ensure_ascii=False),
            }],
        }],
    )
    raw = (resp.output_text or "").strip()
    logger.info("INSIGHTS raw response (%d chars): %s", len(raw), raw[:1500])
    return _parse_insight_json(raw)


def gerar_insight_avaliacao(
    meta: Dict[str, Any],
    reviews: List[Dict[str, Any]],
    questoes_meta: Optional[Dict[str, Dict[str, Any]]] = None,
    student_names: Optional[Dict[str, str]] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    """Insight de UMA avaliação: métricas em Python + qualitativo do LLM sobre
    os pareceres. Função síncrona — o chamador embrulha em asyncio.to_thread."""
    metricas = calcular_metricas(reviews)
    entrada = montar_input_avaliacao(meta, reviews, questoes_meta, student_names)
    qualitativo = _normalizar_qualitativo(_chamar_llm(INSIGHT_SYSTEM_V1, entrada, model))
    return {
        **qualitativo,
        "metricas": metricas,
        "escopo": "avaliacao",
        "versao_prompt": INSIGHT_PROMPT_VERSION,
    }


def _compactar_insight_aluno(item: Dict[str, Any]) -> Dict[str, Any]:
    """Recorte enxuto de um insight individual para entrar no prompt do
    consolidado — só o que ajuda a caracterizar a turma."""
    ins = item.get("insight_json") or {}
    return {
        "student_id": item.get("student_id"),
        "nome": item.get("nome") or "Aluno",
        "resumo": _truncar(ins.get("resumo"), 400),
        "topicos": [
            {"topico": t.get("topico"), "desempenho": t.get("desempenho")}
            for t in (ins.get("topicos") or [])
            if isinstance(t, dict)
        ],
        "pontos_fortes": (ins.get("pontos_fortes") or [])[:4],
        "necessidades": (ins.get("necessidades") or [])[:4],
        "media_pct": ((ins.get("metricas") or {}).get("media_pct")),
    }


def gerar_insight_consolidado(
    meta_turma: Dict[str, Any],
    insights_avaliacoes: List[Dict[str, Any]],
    insights_alunos: Optional[List[Dict[str, Any]]] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    """Consolidado da TURMA a partir dos insights por avaliação (não relê os
    pareceres). `insights_avaliacoes` = [{exam_application_id, exam_title,
    gerado_em, insight_json}]. `insights_alunos` = [{student_id, nome,
    insight_json}] faz a turma ser representada por cada aluno. A evolução é
    calculada em Python."""
    evolucao = [
        {
            "exam_application_id": i.get("exam_application_id"),
            "exam_title": i.get("exam_title"),
            "gerado_em": i.get("gerado_em"),
            "media": ((i.get("insight_json") or {}).get("metricas") or {}).get("media"),
        }
        for i in insights_avaliacoes
    ]

    entrada = {
        "turma": meta_turma.get("class_name"),
        "disciplina": meta_turma.get("subject_name"),
        "avaliacoes": [
            {
                "titulo": i.get("exam_title"),
                "gerado_em": i.get("gerado_em"),
                "insight": {
                    k: v
                    for k, v in (i.get("insight_json") or {}).items()
                    if k in ("resumo_executivo", "erros_recorrentes", "alunos_atencao",
                             "recomendacoes", "topicos", "metricas")
                },
            }
            for i in insights_avaliacoes
        ],
    }
    if insights_alunos:
        entrada["alunos"] = [_compactar_insight_aluno(a) for a in insights_alunos]

    qualitativo = _normalizar_qualitativo(
        _chamar_llm(INSIGHT_CONSOLIDADO_SYSTEM_V1, entrada, model)
    )
    qualitativo.setdefault("erros_persistentes", [])
    return {
        **qualitativo,
        "evolucao": evolucao,
        "escopo": "turma",
        "versao_prompt": INSIGHT_PROMPT_VERSION,
    }
