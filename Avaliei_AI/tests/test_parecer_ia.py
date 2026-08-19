"""Testes do PARECER DA IA por questão e da FUSÃO com o parecer do professor.
O cliente OpenAI é mockado (nenhuma chamada de rede) — as chamadas passam pelo
wrapper determinístico do corrector, então é `corrector.client` que se mocka.
Roda sem pytest:  python tests/test_parecer_ia.py"""

import json
import os
import sys

os.environ.setdefault("OPENAI_API_KEY", "test-dummy-key")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pipeline.corrector as corrector  # noqa: E402
from pipeline.parecer_ia import (  # noqa: E402
    _PARECER_EM_BRANCO,
    fundir_pareceres,
    gerar_pareceres_aluno,
    montar_input_parecer,
)


class _FakeResponse:
    def __init__(self, text):
        self.output_text = text


class _FakeResponses:
    def __init__(self, text):
        self._text = text
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        return _FakeResponse(self._text)


class _FakeClient:
    """Substitui corrector.client; registra as chamadas para inspeção."""

    def __init__(self, text):
        self.responses = _FakeResponses(text)


def _com_client(text, fn):
    """Roda `fn` com o client do corrector mockado; devolve (resultado, fake)."""
    fake = _FakeClient(text)
    orig = corrector.client
    corrector.client = fake
    try:
        return fn(), fake
    finally:
        corrector.client = orig


def _questao(qid, numero, transcricao="Resolveu por substituição.", tipo="discursiva", **extra):
    q = {
        "id_questao": qid,
        "numero": numero,
        "item_label": None,
        "enunciado": f"Enunciado da questão {numero}",
        "gabarito": "x = 4",
        "valor_maximo": 2.0,
        "tipo_questao": tipo,
        "ia": {"transcricao": transcricao},
    }
    q.update(extra)
    return q


META = {"nome_aluno": "Lucas", "exam_title": "Prova 1", "subject_name": "Matemática"}


# ── gerar_pareceres_aluno ────────────────────────────────────────────────────

def test_parse_por_questao():
    llm_out = {"itens": [
        {"id_questao": "q1", "parecer": "Aplicou a substituição corretamente.",
         "erros_identificados": [], "pontos_fortes": ["domina substituição"], "confianca": 0.9},
        {"id_questao": "q2", "parecer": "Errou o sinal na distributiva.",
         "erros_identificados": ["sinal na distributiva"], "pontos_fortes": [], "confianca": 0.8},
    ]}
    out, _ = _com_client(json.dumps(llm_out, ensure_ascii=False), lambda: gerar_pareceres_aluno(
        META, [_questao("q1", 1), _questao("q2", 2)]))

    assert set(out) == {"q1", "q2"}
    assert out["q1"]["parecer"] == "Aplicou a substituição corretamente."
    assert out["q1"]["pontos_fortes"] == ["domina substituição"]
    assert out["q2"]["erros_identificados"] == ["sinal na distributiva"]
    assert out["q1"]["versao_prompt"] == "parecer_ia_v1"
    assert out["q1"]["gerado_em"]


def test_descarta_id_desconhecido():
    llm_out = {"itens": [
        {"id_questao": "q1", "parecer": "Ok."},
        {"id_questao": "INVENTADA", "parecer": "Não deveria entrar."},
    ]}
    out, _ = _com_client(json.dumps(llm_out), lambda: gerar_pareceres_aluno(META, [_questao("q1", 1)]))
    assert set(out) == {"q1"}


def test_questao_em_branco_nao_vai_ao_llm():
    """Sem resolução não há o que analisar: parecer fixo, sem gastar chamada."""
    llm_out = {"itens": [{"id_questao": "q1", "parecer": "Analisou."}]}
    out, fake = _com_client(json.dumps(llm_out), lambda: gerar_pareceres_aluno(
        META, [_questao("q1", 1), _questao("q2", 2, transcricao="")]))

    assert out["q2"]["parecer"] == _PARECER_EM_BRANCO
    assert out["q2"]["modelo_ia"] == "deterministico"
    # só q1 foi enviada ao LLM
    enviado = json.loads(fake.responses.calls[0]["input"][0]["content"][0]["text"])
    assert [q["id_questao"] for q in enviado["questoes"]] == ["q1"]


def test_todas_em_branco_nao_chama_llm():
    out, fake = _com_client("{}", lambda: gerar_pareceres_aluno(
        META, [_questao("q1", 1, transcricao=""), _questao("q2", 2, transcricao="")]))
    assert fake.responses.calls == []
    assert out["q1"]["parecer"] == _PARECER_EM_BRANCO


def test_code_fences_no_output():
    llm_out = {"itens": [{"id_questao": "q1", "parecer": "Certo."}]}
    raw = "```json\n" + json.dumps(llm_out) + "\n```"
    out, _ = _com_client(raw, lambda: gerar_pareceres_aluno(META, [_questao("q1", 1)]))
    assert out["q1"]["parecer"] == "Certo."


def test_objetiva_usa_letras_detectadas():
    q = _questao("q1", 1, tipo="multipla_escolha", ia={"letras_detectadas": ["b"]})
    entrada = montar_input_parecer(META, [q])
    assert entrada["questoes"][0]["resolucao_aluno"] == "Alternativas marcadas: b"


def test_confianca_clampada():
    llm_out = {"itens": [{"id_questao": "q1", "parecer": "Ok.", "confianca": 7.5}]}
    out, _ = _com_client(json.dumps(llm_out), lambda: gerar_pareceres_aluno(META, [_questao("q1", 1)]))
    assert out["q1"]["confianca"] == 1.0


# ── fundir_pareceres ─────────────────────────────────────────────────────────

def _item(qid, professor, ia):
    return {"id_questao": qid, "questao": qid, "parecer_professor": professor, "parecer_ia": ia}


def test_fusao_basica():
    llm_out = {"itens": [{"id_questao": "q1", "parecer_fusao": "Texto fundido."}]}
    out, _ = _com_client(json.dumps(llm_out), lambda: fundir_pareceres(
        META, [_item("q1", "Errou o sinal.", "Erro de sinal na distributiva.")]))
    assert out["q1"] == "Texto fundido."


def test_sem_parecer_ia_copia_do_professor_sem_llm():
    out, fake = _com_client("{}", lambda: fundir_pareceres(
        META, [_item("q1", "Só o professor escreveu.", "")]))
    assert out["q1"] == "Só o professor escreveu."
    assert fake.responses.calls == []


def test_item_omitido_pelo_llm_cai_no_professor():
    """O parecer do professor jamais se perde por omissão do modelo."""
    llm_out = {"itens": [{"id_questao": "q1", "parecer_fusao": "Fundido."}]}
    out, _ = _com_client(json.dumps(llm_out), lambda: fundir_pareceres(
        META, [_item("q1", "Prof 1.", "IA 1."), _item("q2", "Prof 2.", "IA 2.")]))
    assert out["q1"] == "Fundido."
    assert out["q2"] == "Prof 2."


def test_fusao_sem_parecer_do_professor_e_ignorada():
    """Questão sem parecer do professor não entra — o finalize já exige parecer,
    então isso só ocorreria em estado inconsistente; não inventamos texto."""
    out, fake = _com_client("{}", lambda: fundir_pareceres(META, [_item("q1", "", "Só a IA falou.")]))
    assert out == {}
    assert fake.responses.calls == []


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for fn in fns:
        fn()
        print(f"PASS  {fn.__name__}")
    print(f"\nAll {len(fns)} test(s) passed.")
