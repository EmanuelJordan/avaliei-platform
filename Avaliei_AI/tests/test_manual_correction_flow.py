"""Testes da preparação da CORREÇÃO MANUAL (`preparar_correcao_manual`):
objetivas ganham auto-nota determinística (crédito parcial, sem IA) e
discursivas ficam SEM nota (o professor dá nota + parecer). Nenhuma chamada
de LLM pode acontecer. Roda sem pytest:  python tests/test_manual_correction_flow.py

Define um OPENAI_API_KEY fictício antes de importar `corrector`, pois o módulo
instancia `OpenAI()` no carregamento (não faz chamada de rede)."""

import asyncio
import os
import sys

os.environ.setdefault("OPENAI_API_KEY", "test-dummy-key")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pipeline.corrector as corrector  # noqa: E402
from pipeline.corrector import preparar_correcao_manual  # noqa: E402

GABARITO_MC = "CORRETA:b\nA) um\nB) dois\nC) tres"


def _payload_e_interpretacao():
    payload = {
        "tipo": "prova_fisica",
        "id_escola": "esc-1",
        "id_professor": "prof-1",
        "id_prova": "tpl-1",
        "exam_application_id": "app-1",
        "id_aluno": "alu-1",
        "nome_aluno": "Aluno Teste",
        "turma": "3A",
    }
    questoes = [
        {
            "id_questao": "q1",
            "numero": 1,
            "item_label": None,
            "group_context": None,
            "enunciado": "Objetiva certa",
            "enunciado_imagens": [],
            "gabarito": GABARITO_MC,
            "gabarito_imagem": None,
            "valor_maximo": 2.0,
            "id_disciplina": 1002,
            "tipo_questao": "multipla_escolha",
            "ia": {"transcricao": "Marcação detectada: b", "letras_detectadas": ["b"], "precisao_leitura": 1.0},
            "final": {"nota_final": None, "feedback_professor": None, "ajustada": False},
            "needs_human_review": False,
        },
        {
            "id_questao": "q2",
            "numero": 2,
            "item_label": None,
            "group_context": None,
            "enunciado": "Objetiva errada",
            "enunciado_imagens": [],
            "gabarito": GABARITO_MC,
            "gabarito_imagem": None,
            "valor_maximo": 1.0,
            "id_disciplina": 1002,
            "tipo_questao": "multipla_escolha",
            "ia": {"transcricao": "Marcação detectada: a", "letras_detectadas": ["a"], "precisao_leitura": 1.0},
            "final": {"nota_final": None, "feedback_professor": None, "ajustada": False},
            "needs_human_review": False,
        },
        {
            "id_questao": "q3",
            "numero": 3,
            "item_label": None,
            "group_context": None,
            "enunciado": "Discursiva",
            "enunciado_imagens": [],
            "gabarito": "Resolução esperada: x = 2",
            "gabarito_imagem": None,
            "valor_maximo": 3.0,
            "id_disciplina": 1002,
            "tipo_questao": "discursiva",
            "ia": {"transcricao": "x = 2 pois 2 + 2 = 4", "precisao_leitura": 0.9},
            "final": {"nota_final": None, "feedback_professor": None, "ajustada": False},
            "needs_human_review": False,
        },
        {
            "id_questao": "q4",
            "numero": 4,
            "item_label": None,
            "group_context": None,
            "enunciado": "Objetiva em branco",
            "enunciado_imagens": [],
            "gabarito": GABARITO_MC,
            "gabarito_imagem": None,
            "valor_maximo": 1.0,
            "id_disciplina": 1002,
            "tipo_questao": "multipla_escolha",
            "ia": {"transcricao": "Marcação detectada: (em branco)", "letras_detectadas": [], "precisao_leitura": 0.5},
            "final": {"nota_final": None, "feedback_professor": None, "ajustada": False},
            "needs_human_review": True,
        },
    ]
    interpretacao = {
        "id_prova": "tpl-1",
        "id_aluno": "alu-1",
        "nome_aluno": "Aluno Teste",
        "turma": "3A",
        "id_escola": "esc-1",
        "id_professor": "prof-1",
        "tipo": "prova_fisica",
        "questoes": questoes,
    }
    return payload, interpretacao


def _preparar(fresh=None):
    payload, interp = _payload_e_interpretacao()
    return asyncio.run(preparar_correcao_manual(payload, interp, fresh_gabaritos=fresh or {}))


def _q(result, id_questao):
    return next(q for q in result["questoes"] if q["id_questao"] == id_questao)


def test_nao_chama_llm():
    """A preparação manual NUNCA pode chamar o LLM (nenhuma request à OpenAI)."""

    class _BoomResponses:
        def create(self, *args, **kwargs):
            raise AssertionError("client.responses.create não pode ser chamado na correção manual")

    class _BoomClient:
        responses = _BoomResponses()

    orig = corrector.client
    corrector.client = _BoomClient()
    try:
        result = _preparar()
    finally:
        corrector.client = orig
    assert len(result["questoes"]) == 4


def test_mc_auto_pontuada():
    result = _preparar()
    certa = _q(result, "q1")
    errada = _q(result, "q2")
    branco = _q(result, "q4")

    assert certa["final"]["nota_final"] == 2.0
    assert certa["ia"]["nota_ia"] == 2.0
    assert errada["final"]["nota_final"] == 0.0
    assert branco["final"]["nota_final"] == 0.0
    assert branco["needs_human_review"] is True
    # nota automática não conta como ajuste do professor
    for q in (certa, errada, branco):
        assert q["final"]["ajustada"] is False
        assert q["final"].get("parecer") is None


def test_discursiva_sem_nota_preserva_leitura():
    result = _preparar()
    disc = _q(result, "q3")
    assert disc["ia"]["nota_ia"] is None
    assert disc["final"]["nota_final"] is None
    assert disc["final"].get("parecer") is None
    assert disc["ia"]["transcricao"] == "x = 2 pois 2 + 2 = 4"
    assert disc["tipo_questao"] == "discursiva"


def test_gabarito_fresco_sobrescreve_snapshot():
    """O gabarito ATUAL do Supabase (fresh) vence o snapshot do payload."""
    fresh = {"q1": {"gabarito": "CORRETA:a\nA) um\nB) dois\nC) tres", "answer_key_image_url": None}}
    result = _preparar(fresh=fresh)
    q1 = _q(result, "q1")
    # aluno marcou "b"; com o gabarito novo (correta = a) a questão fica errada
    assert q1["final"]["nota_final"] == 0.0


def test_shape_compativel_com_result_json():
    """Campos que as telas de revisão esperam continuam presentes."""
    result = _preparar()
    for key in ("id_prova", "id_aluno", "nome_aluno", "turma", "questoes", "tipo"):
        assert key in result
    q1 = _q(result, "q1")
    for key in ("id_questao", "numero", "tipo_questao", "valor_maximo", "ia", "final", "needs_human_review"):
        assert key in q1
    for key in ("nota_final", "parecer", "feedback_professor", "ajustada", "revisor_id", "revisado_em"):
        assert key in q1["final"]


def test_preserva_parecer_ia_e_fusao():
    """A função reconstrói cada questão do zero — o parecer da IA sobre a
    resolução e a fusão já gerada NÃO podem se perder num reprocessamento.
    Cobre os dois ramos: objetiva (q1) e discursiva (q3)."""
    payload, interp = _payload_e_interpretacao()
    parecer_ia = {
        "parecer": "Aplicou a substituição corretamente.",
        "erros_identificados": [],
        "pontos_fortes": ["domina substituição"],
        "confianca": 0.9,
        "modelo_ia": "gpt-5.2",
        "versao_prompt": "parecer_ia_v1",
        "gerado_em": "2026-07-28T12:00:00+00:00",
    }
    for qid in ("q1", "q3"):
        q = next(x for x in interp["questoes"] if x["id_questao"] == qid)
        q["parecer_ia"] = parecer_ia
        q["final"]["parecer"] = "Parecer do professor."
        q["final"]["parecer_fusao"] = "Texto fundido."
        q["final"]["fusao_gerado_em"] = "2026-07-28T13:00:00+00:00"
        q["final"]["fusao_versao_prompt"] = "fusao_v1"

    result = asyncio.run(preparar_correcao_manual(payload, interp, fresh_gabaritos={}))

    for qid in ("q1", "q3"):
        q = _q(result, qid)
        assert q["parecer_ia"] == parecer_ia, f"{qid}: parecer_ia perdido"
        assert q["final"]["parecer_fusao"] == "Texto fundido.", f"{qid}: fusão perdida"
        assert q["final"]["fusao_versao_prompt"] == "fusao_v1"
        # o parecer ORIGINAL do professor segue intocado ao lado da fusão
        assert q["final"]["parecer"] == "Parecer do professor."

    # questão sem parecer da IA não ganha a chave à toa
    assert "parecer_ia" not in _q(result, "q2")


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for fn in fns:
        fn()
        print(f"PASS  {fn.__name__}")
    print(f"\nAll {len(fns)} test(s) passed.")
