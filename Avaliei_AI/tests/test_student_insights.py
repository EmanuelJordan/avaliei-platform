"""Testes da SAÚDE ACADÊMICA por aluno: métricas determinísticas (evolução no
tempo, médias), montagem do input do LLM e normalização da saída. Também cobre
o consolidado da turma recebendo os insights individuais.
Roda sem pytest:  python tests/test_student_insights.py"""

import json
import os
import sys

os.environ.setdefault("OPENAI_API_KEY", "test-dummy-key")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pipeline.insights as insights  # noqa: E402
from pipeline.insights import (  # noqa: E402
    calcular_metricas_aluno,
    gerar_insight_aluno,
    gerar_insight_consolidado,
    montar_input_aluno,
    montar_input_avaliacao,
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
    def __init__(self, text):
        self.responses = _FakeResponses(text)


def _com_client(text, fn):
    fake = _FakeClient(text)
    orig = insights.client
    insights.client = fake
    try:
        return fn(), fake
    finally:
        insights.client = orig


def _review(app_id, qid, nota, valor, numero, parecer="", fusao=None, tipo="discursiva"):
    r = {
        "exam_application_id": app_id,
        "exam_question_id": qid,
        "student_id": "alu-1",
        "nota": nota,
        "valor_maximo": valor,
        "question_number": numero,
        "item_label": None,
        "tipo_questao": tipo,
        "parecer": parecer,
        "finalizado": True,
    }
    if fusao is not None:
        r["parecer_fusao"] = fusao
    return r


APPS_META = {
    "app-2": {"exam_title": "Prova 2", "applied_at": "2026-05-10"},
    "app-1": {"exam_title": "Prova 1", "applied_at": "2026-03-15"},
}


def _reviews():
    # Prova 1 (março): 3/10 ; Prova 2 (maio): 8/10
    return [
        _review("app-1", "q1", 1.0, 5.0, 1, parecer="Errou o sinal."),
        _review("app-1", "q2", 2.0, 5.0, 2, parecer="Parou no meio."),
        _review("app-2", "q3", 5.0, 5.0, 1, parecer="Resolução completa."),
        _review("app-2", "q4", 3.0, 5.0, 2, parecer="Confundiu a fórmula."),
    ]


# ── métricas ─────────────────────────────────────────────────────────────────

def test_evolucao_ordenada_por_data():
    """A ordem cronológica é o que dá sentido ao gráfico — mesmo com os reviews
    chegando fora de ordem e o dict de metadados desordenado."""
    m = calcular_metricas_aluno(_reviews(), APPS_META)
    assert [e["exam_title"] for e in m["evolucao"]] == ["Prova 1", "Prova 2"]
    assert [e["nota_total"] for e in m["evolucao"]] == [3.0, 8.0]
    assert [e["pct"] for e in m["evolucao"]] == [0.3, 0.8]


def test_medias_do_aluno():
    m = calcular_metricas_aluno(_reviews(), APPS_META)
    assert m["total_avaliacoes"] == 2
    assert m["questoes_avaliadas"] == 4
    assert m["media"] == 5.5          # (3 + 8) / 2
    assert m["media_pct"] == 0.55     # 11 / 20


def test_prova_sem_data_vai_para_o_fim():
    reviews = _reviews() + [_review("app-3", "q5", 4.0, 5.0, 1, parecer="...")]
    m = calcular_metricas_aluno(reviews, APPS_META)  # app-3 não está no meta
    assert [e["exam_title"] for e in m["evolucao"]] == ["Prova 1", "Prova 2", "Avaliação"]


def test_metricas_sem_reviews():
    m = calcular_metricas_aluno([], {})
    assert m["total_avaliacoes"] == 0
    assert m["media"] == 0.0
    assert m["evolucao"] == []


# ── input do LLM ─────────────────────────────────────────────────────────────

def test_input_agrupa_por_avaliacao_em_ordem():
    entrada = montar_input_aluno(
        {"student_name": "Lucas", "subject_name": "Matemática"}, _reviews(), APPS_META
    )
    assert entrada["aluno"] == "Lucas"
    assert [a["avaliacao"] for a in entrada["avaliacoes"]] == ["Prova 1", "Prova 2"]
    assert len(entrada["avaliacoes"][0]["questoes"]) == 2
    assert entrada["avaliacoes"][0]["questoes"][0]["pct"] == 0.2


def test_input_prefere_a_fusao():
    """O insumo canônico é o parecer FUNDIDO; sem fusão, cai no do professor."""
    reviews = [
        _review("app-1", "q1", 1.0, 5.0, 1, parecer="Do professor.", fusao="Texto fundido."),
        _review("app-1", "q2", 2.0, 5.0, 2, parecer="Só do professor."),
    ]
    entrada = montar_input_aluno({}, reviews, APPS_META)
    pareceres = [q["parecer"] for q in entrada["avaliacoes"][0]["questoes"]]
    assert "Texto fundido." in pareceres
    assert "Só do professor." in pareceres
    assert "Do professor." not in pareceres


def test_insight_avaliacao_tambem_prefere_a_fusao():
    reviews = [_review("app-1", "q1", 1.0, 5.0, 1, parecer="Do professor.", fusao="Fundido.")]
    entrada = montar_input_avaliacao({}, reviews)
    assert entrada["questoes"][0]["pareceres"][0]["parecer"] == "Fundido."


# ── geração + normalização ───────────────────────────────────────────────────

def _llm_aluno():
    return {
        "resumo": "Evoluiu bem entre as provas.",
        "topicos": [
            {"topico": "Equações", "desempenho": 0.3, "evidencia": "erros de sinal"},
            {"topico": "Frações", "desempenho": 1.4, "evidencia": "acima do limite"},
            {"topico": "", "desempenho": 0.5, "evidencia": "sem nome — descartado"},
            {"topico": "Geometria", "desempenho": "invalido", "evidencia": "não numérico"},
        ],
        "pontos_fortes": ["organização", 42],
        "necessidades": ["sinal na distributiva"],
        "recomendacoes_estudo": [{"titulo": "Revisar sinais", "descricao": "10 exercícios"}],
    }


def test_gerar_insight_aluno_normaliza():
    out, _ = _com_client(json.dumps(_llm_aluno(), ensure_ascii=False), lambda: gerar_insight_aluno(
        {"student_name": "Lucas"}, _reviews(), APPS_META))

    topicos = {t["topico"]: t["desempenho"] for t in out["topicos"]}
    assert topicos["Equações"] == 0.3
    assert topicos["Frações"] == 1.0        # clampado em 1
    assert topicos["Geometria"] == 0.0      # não numérico → 0
    assert "" not in topicos                # tópico sem nome descartado
    assert out["pontos_fortes"] == ["organização"]   # não-string descartado
    assert out["escopo"] == "aluno"
    # a parte quantitativa vem do Python, não do LLM
    assert [e["nota_total"] for e in out["evolucao"]] == [3.0, 8.0]
    assert out["metricas"]["media"] == 5.5


def test_gerar_insight_aluno_listas_default():
    """Resposta pobre do LLM não pode quebrar o frontend."""
    out, _ = _com_client('{"resumo": "ok"}', lambda: gerar_insight_aluno({}, _reviews(), APPS_META))
    for key in ("topicos", "pontos_fortes", "necessidades", "recomendacoes_estudo"):
        assert out[key] == [], key


# ── consolidado representando cada aluno ─────────────────────────────────────

def test_consolidado_recebe_os_alunos():
    llm_out = {"resumo_executivo": "...", "erros_recorrentes": [], "recomendacoes": [],
               "topicos": [], "alunos_atencao": [], "destaques_positivos": []}
    avaliacoes = [{
        "exam_application_id": "app-1", "exam_title": "Prova 1",
        "gerado_em": "2026-03-15T10:00:00+00:00",
        "insight_json": {"metricas": {"media": 5.0}, "resumo_executivo": "..."},
    }]
    alunos = [{
        "student_id": "alu-1", "nome": "Lucas",
        "insight_json": {
            "resumo": "Evoluiu.",
            "topicos": [{"topico": "Equações", "desempenho": 0.3, "evidencia": "x"}],
            "pontos_fortes": ["organização"], "necessidades": ["sinais"],
            "metricas": {"media_pct": 0.55},
        },
    }]
    _, fake = _com_client(json.dumps(llm_out), lambda: gerar_insight_consolidado(
        {"class_name": "3A"}, avaliacoes, alunos))

    enviado = json.loads(fake.responses.calls[0]["input"][0]["content"][0]["text"])
    assert "alunos" in enviado, "o consolidado precisa representar cada aluno"
    assert enviado["alunos"][0]["nome"] == "Lucas"
    assert enviado["alunos"][0]["topicos"][0]["topico"] == "Equações"
    assert enviado["alunos"][0]["media_pct"] == 0.55


def test_consolidado_sem_alunos_continua_funcionando():
    """Retrocompatível: turma sem insights individuais ainda gera consolidado."""
    llm_out = {"resumo_executivo": "...", "erros_recorrentes": [], "recomendacoes": [],
               "topicos": [], "alunos_atencao": [], "destaques_positivos": []}
    avaliacoes = [{
        "exam_application_id": "app-1", "exam_title": "Prova 1",
        "gerado_em": "2026-03-15T10:00:00+00:00",
        "insight_json": {"metricas": {"media": 5.0}},
    }]
    out, fake = _com_client(json.dumps(llm_out), lambda: gerar_insight_consolidado(
        {"class_name": "3A"}, avaliacoes))
    enviado = json.loads(fake.responses.calls[0]["input"][0]["content"][0]["text"])
    assert "alunos" not in enviado
    assert out["escopo"] == "turma"


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for fn in fns:
        fn()
        print(f"PASS  {fn.__name__}")
    print(f"\nAll {len(fns)} test(s) passed.")
