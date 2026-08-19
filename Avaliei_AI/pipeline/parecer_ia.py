"""Parecer da IA por questão + fusão com o parecer do professor.

No pivot v2 a IA parou de dar nota, mas voltou a OLHAR a resolução: aqui ela lê
a transcrição já conferida pelo professor (mais o enunciado, o gabarito e o
valor da questão) e escreve uma análise pedagógica própria — sem nota, que
continua sendo do professor.

Depois que o professor finaliza o aluno, `fundir_pareceres` junta os dois
textos num só, INTENSIFICANDO o que ambos enxergaram. A voz do professor é a
autoridade; em divergência, ele prevalece. O parecer original nunca é
sobrescrito (fica em `final.parecer` / `question_reviews.parecer`), e é a
FUSÃO que alimenta os insights.

Ambas as funções são síncronas — o chamador embrulha em asyncio.to_thread,
como o resto do pipeline.
"""

from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from pipeline.corrector import _responses_create_deterministic

logger = logging.getLogger(__name__)

# Sem client próprio: as chamadas passam pelo wrapper determinístico do
# corrector (temperature=0/seed com fallback), que usa o client de lá — é
# `pipeline.corrector.client` que os testes mockam.

PARECER_PROMPT_VERSION = "parecer_ia_v1"
FUSAO_PROMPT_VERSION = "fusao_v1"
MODEL_DEFAULT = os.getenv("OPENAI_MODEL", "gpt-5.2")

_MAX_ENUNCIADO_CHARS = 1500
_MAX_GABARITO_CHARS = 4000
_MAX_RESOLUCAO_CHARS = 4000
_MAX_PARECER_CHARS = 2000

# Resolução vazia não merece uma chamada de LLM — o parecer é óbvio e fixo.
_PARECER_EM_BRANCO = "Questão deixada em branco — não há resolução para analisar."


def _agora() -> str:
    return datetime.now(timezone.utc).isoformat()


def _truncar(texto: Optional[str], limite: int) -> str:
    t = (texto or "").strip()
    if len(t) <= limite:
        return t
    return t[:limite] + "…"


def _label_questao(q: Dict[str, Any]) -> str:
    numero = q.get("numero")
    item = (q.get("item_label") or "").strip()
    base = str(numero) if numero is not None else str(q.get("id_questao"))
    return f"{base}{item}" if item else base


def _parse_json_ia(raw: str) -> Dict[str, Any]:
    """Remove code fences e valida o JSON (mesmo padrão do parser da leitura
    Vision e do módulo de insights)."""
    raw = (raw or "").strip()
    if raw.startswith("```"):
        raw = raw.split("\n", 1)[-1]
    if raw.endswith("```"):
        raw = raw[:-3].strip()
    try:
        out = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError("Resposta da IA de parecer não é JSON válido.") from exc
    if not isinstance(out, dict):
        raise ValueError("Resposta da IA de parecer não é um objeto JSON.")
    return out


def _lista_de_strings(valor: Any, limite: int = 6) -> List[str]:
    if not isinstance(valor, list):
        return []
    out: List[str] = []
    for item in valor:
        if isinstance(item, str) and item.strip():
            out.append(item.strip())
        if len(out) >= limite:
            break
    return out


def _resolucao_do_aluno(q: Dict[str, Any]) -> str:
    """O que o aluno produziu, do jeito que a leitura (já conferida pelo
    professor) registrou: transcrição na discursiva, letras na objetiva."""
    ia = q.get("ia") or {}
    if q.get("tipo_questao") == "multipla_escolha":
        letras = ia.get("letras_detectadas") or []
        if isinstance(letras, list) and letras:
            return "Alternativas marcadas: " + ", ".join(str(x) for x in letras)
        return ""
    return _truncar(ia.get("transcricao"), _MAX_RESOLUCAO_CHARS)


PARECER_IA_SYSTEM_V1 = """Você é um assistente de correção pedagógica. Para UM aluno, você recebe todas as questões de uma avaliação: o enunciado, o gabarito do professor, o valor da questão e a RESOLUÇÃO DO ALUNO — que é a transcrição do manuscrito (já conferida pelo professor) ou a marcação da objetiva.

Sua missão: para CADA questão, escrever uma análise pedagógica da resolução daquele aluno, que ajude o professor a enxergar o raciocínio por trás do acerto ou do erro.

Regras invioláveis:
- Você NÃO atribui nota. A nota é do professor; nunca sugira uma.
- Baseie-se EXCLUSIVAMENTE na resolução fornecida. Nunca invente passos, contas ou intenções que não estejam no texto transcrito.
- Se a transcrição tiver marcas [ILEGÍVEL] ou estiver truncada, diga o que dá para afirmar e registre a limitação — não preencha lacunas com suposição.
- Seja concreto e específico: cite o passo/conceito exato onde o aluno acertou ou errou, não generalidades ("estudou pouco", "faltou atenção").
- Escreva em português do Brasil, em 2 a 5 frases, dirigindo-se ao professor (terceira pessoa sobre o aluno).

Responda SOMENTE um objeto JSON (sem markdown, sem comentários) com este contrato:
{
  "itens": [
    {
      "id_questao": "<o id exato recebido>",
      "parecer": "análise pedagógica em texto corrido",
      "erros_identificados": ["erro conceitual ou procedimental específico"],
      "pontos_fortes": ["o que o aluno demonstrou dominar"],
      "confianca": <float 0-1, quão segura é a leitura da resolução>
    }
  ]
}

Devolva um item para CADA questão recebida, usando o id_questao exatamente como veio. Listas vazias são aceitáveis quando não há evidência."""


def montar_input_parecer(meta: Dict[str, Any], questoes: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Formato compacto que vai no prompt: só o necessário para julgar a
    resolução, com truncagem para não estourar o contexto."""
    itens = []
    for q in questoes:
        item: Dict[str, Any] = {
            "id_questao": str(q.get("id_questao")),
            "questao": _label_questao(q),
            "tipo_questao": q.get("tipo_questao"),
            "valor_maximo": q.get("valor_maximo"),
            "enunciado": _truncar(q.get("enunciado"), _MAX_ENUNCIADO_CHARS),
            "gabarito": _truncar(q.get("gabarito"), _MAX_GABARITO_CHARS),
            "resolucao_aluno": _resolucao_do_aluno(q),
        }
        contexto = _truncar(q.get("group_context"), _MAX_ENUNCIADO_CHARS)
        if contexto:
            item["contexto_compartilhado"] = contexto
        itens.append(item)
    return {
        "aluno": meta.get("nome_aluno") or "Aluno",
        "avaliacao": meta.get("exam_title") or "Avaliação",
        "disciplina": meta.get("subject_name"),
        "questoes": itens,
    }


def _chamar_llm(system: str, user_payload: Dict[str, Any], model: Optional[str]) -> Dict[str, Any]:
    """Uma chamada determinística à Responses API, via o wrapper do corrector."""
    resp = _responses_create_deterministic(
        model=model or MODEL_DEFAULT,
        instructions=system,
        model_input=[{
            "role": "user",
            "content": [{
                "type": "input_text",
                "text": json.dumps(user_payload, ensure_ascii=False),
            }],
        }],
    )
    raw = (resp.output_text or "").strip()
    logger.info("PARECER_IA raw response (%d chars): %s", len(raw), raw[:1500])
    return _parse_json_ia(raw)


def gerar_pareceres_aluno(
    meta: Dict[str, Any],
    questoes: List[Dict[str, Any]],
    model: Optional[str] = None,
) -> Dict[str, Dict[str, Any]]:
    """Analisa a resolução do aluno em TODAS as questões numa única chamada.

    `questoes` são os dicts do `result_json` (com `ia.transcricao` /
    `ia.letras_detectadas`). Devolve `{id_questao: bloco_parecer_ia}` pronto
    para gravar. Questões em branco não vão ao LLM — recebem um parecer fixo.
    Itens com id desconhecido na resposta são descartados.
    """
    if not questoes:
        return {}

    gerado_em = _agora()
    modelo = model or MODEL_DEFAULT
    out: Dict[str, Dict[str, Any]] = {}

    para_llm: List[Dict[str, Any]] = []
    for q in questoes:
        qid = str(q.get("id_questao") or "")
        if not qid:
            continue
        if _resolucao_do_aluno(q):
            para_llm.append(q)
        else:
            out[qid] = {
                "parecer": _PARECER_EM_BRANCO,
                "erros_identificados": [],
                "pontos_fortes": [],
                "confianca": 1.0,
                "modelo_ia": "deterministico",
                "versao_prompt": PARECER_PROMPT_VERSION,
                "gerado_em": gerado_em,
            }

    if not para_llm:
        return out

    resposta = _chamar_llm(PARECER_IA_SYSTEM_V1, montar_input_parecer(meta, para_llm), modelo)
    validos = {str(q.get("id_questao")) for q in para_llm}

    itens = resposta.get("itens")
    for item in itens if isinstance(itens, list) else []:
        if not isinstance(item, dict):
            continue
        qid = str(item.get("id_questao") or "")
        if qid not in validos:
            logger.warning("PARECER_IA: item com id_questao desconhecido descartado: %r", qid)
            continue
        parecer = (item.get("parecer") or "").strip()
        if not parecer:
            continue
        try:
            confianca = float(item.get("confianca"))
        except (TypeError, ValueError):
            confianca = None
        out[qid] = {
            "parecer": _truncar(parecer, _MAX_PARECER_CHARS),
            "erros_identificados": _lista_de_strings(item.get("erros_identificados")),
            "pontos_fortes": _lista_de_strings(item.get("pontos_fortes")),
            "confianca": max(0.0, min(1.0, confianca)) if confianca is not None else None,
            "modelo_ia": modelo,
            "versao_prompt": PARECER_PROMPT_VERSION,
            "gerado_em": gerado_em,
        }

    faltando = validos - set(out)
    if faltando:
        logger.warning("PARECER_IA: %d questão(ões) sem parecer na resposta: %s", len(faltando), faltando)
    return out


FUSAO_SYSTEM_V1 = """Você funde, questão a questão, o PARECER DO PROFESSOR com a ANÁLISE DA IA sobre a resolução do aluno, produzindo UM único parecer coeso.

Hierarquia (inviolável):
- O parecer do professor é a AUTORIDADE. Preserve a voz, o vocabulário, o tom e TODAS as observações dele.
- Onde os dois APONTAM A MESMA COISA, INTENSIFIQUE: trate como o achado central do parecer, dê a ele mais espaço e detalhe do que aos demais pontos. Convergência é sinal forte.
- Da análise da IA, acrescente apenas o que COMPLEMENTA sem contradizer o professor (o passo exato do erro, o conceito envolvido).
- Em qualquer divergência, o professor prevalece e a leitura da IA é descartada em silêncio.
- Não invente nada que não esteja em um dos dois pareceres.

Forma do texto final:
- Português do Brasil, 2 a 6 frases, texto corrido dirigido ao professor.
- NUNCA mencione "IA", "professor", "análise automática" ou a existência de duas fontes. O parecer deve soar como um único texto escrito de uma vez.
- Não atribua nem sugira nota.

Responda SOMENTE um objeto JSON (sem markdown) com este contrato:
{"itens": [{"id_questao": "<o id exato recebido>", "parecer_fusao": "texto único"}]}

Devolva um item para CADA questão recebida."""


def fundir_pareceres(
    meta: Dict[str, Any],
    itens: List[Dict[str, Any]],
    model: Optional[str] = None,
) -> Dict[str, str]:
    """Funde os pareceres de todas as questões de um aluno numa única chamada.

    `itens` = [{id_questao, questao, parecer_professor, parecer_ia}]. Questões
    sem `parecer_ia` não vão ao LLM: a fusão é o próprio parecer do professor.
    Questão que o LLM não devolver cai no mesmo fallback — o parecer do
    professor nunca se perde.
    """
    out: Dict[str, str] = {}
    para_llm: List[Dict[str, Any]] = []

    for item in itens:
        qid = str(item.get("id_questao") or "")
        if not qid:
            continue
        professor = (item.get("parecer_professor") or "").strip()
        ia = (item.get("parecer_ia") or "").strip()
        if professor and ia:
            para_llm.append({
                "id_questao": qid,
                "questao": item.get("questao") or qid,
                "parecer_professor": _truncar(professor, _MAX_PARECER_CHARS),
                "parecer_ia": _truncar(ia, _MAX_PARECER_CHARS),
            })
        elif professor:
            out[qid] = professor

    if not para_llm:
        return out

    payload = {
        "aluno": meta.get("nome_aluno") or "Aluno",
        "avaliacao": meta.get("exam_title") or "Avaliação",
        "disciplina": meta.get("subject_name"),
        "questoes": para_llm,
    }
    resposta = _chamar_llm(FUSAO_SYSTEM_V1, payload, model)
    validos = {i["id_questao"]: i["parecer_professor"] for i in para_llm}

    itens_resp = resposta.get("itens")
    for item in itens_resp if isinstance(itens_resp, list) else []:
        if not isinstance(item, dict):
            continue
        qid = str(item.get("id_questao") or "")
        if qid not in validos:
            logger.warning("FUSAO: item com id_questao desconhecido descartado: %r", qid)
            continue
        fundido = (item.get("parecer_fusao") or "").strip()
        if fundido:
            out[qid] = _truncar(fundido, _MAX_PARECER_CHARS)

    # Fallback: nada do professor pode se perder por omissão do LLM.
    for qid, professor in validos.items():
        if qid not in out:
            logger.warning("FUSAO: questão %s sem fusão na resposta; usando o parecer do professor.", qid)
            out[qid] = professor

    return out
