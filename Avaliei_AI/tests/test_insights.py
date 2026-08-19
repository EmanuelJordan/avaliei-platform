"""Testes do pipeline de INSIGHTS por turma: métricas determinísticas em
Python, montagem do input do LLM a partir dos pareceres do professor e a
geração (com o cliente OpenAI mockado — nenhuma chamada de rede).
Roda sem pytest:  python tests/test_insights.py"""

import json
import os
import sys

os.environ.setdefault("OPENAI_API_KEY", "test-dummy-key")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pipeline.insights as insights  # noqa: E402
from pipeline.insights import (  # noqa: E402
    calcular_metricas,
    montar_input_avaliacao,
    gerar_insight_avaliacao,
    gerar_insight_consolidado,
)


def _review(qid, aluno, nota, valor, numero, tipo="discursiva", parecer="", item=None):
    return {
        "exam_question_id": qid,
        "student_id": aluno,
        "nota": nota,
        "valor_maximo": valor,
        "question_number": numero,
        "item_label": item,
        "tipo_questao": tipo,
        "parecer": parecer,
        "finalizado": True,
    }


def _reviews_fixture():
    # 2 alunos × 3 questões; prova vale 10 (2 + 4 + 4)
    return [
        _review("q1", "alu1", 2.0, 2.0, 1, tipo="multipla_escolha", parecer="Acertou."),
        _review("q2", "alu1", 4.0, 4.0, 2, parecer="Resolução completa e organizada."),
        _review("q3", "alu1", 2.0, 4.0, 3, parecer="Errou o sinal na distributiva."),
        _review("q1", "alu2", 0.0, 2.0, 1, tipo="multipla_escolha", parecer="Marcou b, correta c."),
        _review("q2", "alu2", 2.0, 4.0, 2, parecer="Montou a equação mas parou no meio."),
        _review("q3", "alu2", 0.0, 4.0, 3, parecer="Em branco."),
    ]


def test_metricas_basicas():
    m = calcular_metricas(_reviews_fixture())
    assert m["total_alunos"] == 2
    assert m["media"] == 5.0        # (8 + 2) / 2, na escala da prova
    assert m["mediana"] == 5.0
    assert m["max_total"] == 10.0
    assert m["media_pct"] == 0.5


def test_metricas_distribuicao_normalizada():
    m = calcular_metricas(_reviews_fixture())
    dist = {d["faixa"]: d["alunos"] for d in m["distribuicao"]}
    # alu1: 8/10 → faixa 8–10; alu2: 2/10 → faixa 2–4 (limite inferior incluso)
    assert dist["8–10"] == 1
    assert dist["2–4"] == 1
    assert sum(dist.values()) == 2
    assert list(dist.keys()) == ["0–2", "2–4", "4–6", "6–8", "8–10"]


def test_metricas_desempenho_por_questao():
    m = calcular_metricas(_reviews_fixture())
    por_q = {q["questao"]: q for q in m["desempenho_por_questao"]}
    assert por_q["1"]["pct_medio"] == 0.5      # (2 + 0) / (2 × 2)
    assert por_q["2"]["pct_medio"] == 0.75     # (4 + 2) / (4 × 2)
    assert por_q["3"]["pct_medio"] == 0.25     # (2 + 0) / (4 × 2)
    assert por_q["3"]["nota_media"] == 1.0
    assert por_q["1"]["tipo_questao"] == "multipla_escolha"


def test_montar_input_agrupa_por_questao_e_nomeia_alunos():
    inp = montar_input_avaliacao(
        {"exam_title": "Prova 1", "class_name": "3A"},
        _reviews_fixture(),
        student_names={"alu1": "Ana", "alu2": "Beto"},
    )
    assert inp["avaliacao"] == "Prova 1"
    questoes = {q["questao"]: q for q in inp["questoes"]}
    assert set(questoes.keys()) == {"1", "2", "3"}
    q3 = questoes["3"]
    assert q3["pct_acerto"] == 0.25
    pareceres_q3 = {p["aluno"]: p["parecer"] for p in q3["pareceres"]}
    assert pareceres_q3["Ana"] == "Errou o sinal na distributiva."
    alunos = {a["aluno"]: a for a in inp["alunos"]}
    assert alunos["Ana"]["nota_total"] == 8.0
    assert alunos["Beto"]["questoes_zeradas"] == 2


def test_montar_input_nao_funde_homonimos():
    """Dois alunos com o MESMO nome não podem virar um só no input do LLM."""
    reviews = [
        _review("q1", "alu1", 2.0, 2.0, 1, parecer="Acertou."),
        _review("q1", "alu2", 0.0, 2.0, 1, parecer="Errou."),
    ]
    inp = montar_input_avaliacao(
        {"exam_title": "P"},
        reviews,
        student_names={"alu1": "João Silva", "alu2": "João Silva"},
    )
    assert len(inp["alunos"]) == 2
    nomes = {a["aluno"] for a in inp["alunos"]}
    assert nomes == {"João Silva", "João Silva (2)"}
    notas = {a["aluno"]: a["nota_total"] for a in inp["alunos"]}
    assert sorted(notas.values()) == [0.0, 2.0]


def test_montar_input_trunca_parecer_longo():
    reviews = [_review("q1", "alu1", 1.0, 2.0, 1, parecer="x" * 2000)]
    inp = montar_input_avaliacao({"exam_title": "P"}, reviews)
    parecer = inp["questoes"][0]["pareceres"][0]["parecer"]
    assert len(parecer) <= 503  # 500 + reticências


class _FakeResponses:
    def __init__(self, payload_text):
        self.payload_text = payload_text
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)

        class _R:
            output_text = self.payload_text

        return _R()


class _FakeClient:
    def __init__(self, payload_text):
        self.responses = _FakeResponses(payload_text)


_LLM_AVALIACAO = {
    "resumo_executivo": "Turma foi bem nas objetivas e mal em fatoração.",
    "erros_recorrentes": [
        {
            "titulo": "Erro de sinal na distributiva",
            "descricao": "Vários alunos trocam o sinal ao distribuir.",
            "frequencia": 2,
            "alunos_afetados": [{"student_id": "alu1", "nome": "Ana"}],
            "questoes": ["3"],
            "exemplos_pareceres": ["Errou o sinal na distributiva."],
            "severidade": "alta",
        }
    ],
    "alunos_atencao": [
        {"student_id": "alu2", "nome": "Beto", "motivo": "Zerou 2 questões.", "questoes_criticas": ["1", "3"], "nota_total": 2.0}
    ],
    "destaques_positivos": [{"titulo": "Boa organização", "descricao": "Resoluções organizadas."}],
    "recomendacoes": [
        {"titulo": "Retomar distributiva", "descricao": "Revisar produtos notáveis.", "prioridade": 1, "erros_relacionados": ["Erro de sinal na distributiva"]}
    ],
    "topicos": [{"topico": "Fatoração", "desempenho": 0.25, "evidencia": "Questão 3 com 25% de acerto."}],
}


def test_gerar_insight_avaliacao_mescla_metricas_e_llm():
    fake = _FakeClient("```json\n" + json.dumps(_LLM_AVALIACAO, ensure_ascii=False) + "\n```")
    orig = insights.client
    insights.client = fake
    try:
        out = gerar_insight_avaliacao(
            {"exam_title": "Prova 1", "class_name": "3A"},
            _reviews_fixture(),
            student_names={"alu1": "Ana", "alu2": "Beto"},
        )
    finally:
        insights.client = orig

    # quantitativo vem do Python, não do LLM
    assert out["metricas"]["media"] == 5.0
    assert out["metricas"]["desempenho_por_questao"]
    # qualitativo vem do LLM (com fences removidos)
    assert out["resumo_executivo"].startswith("Turma foi bem")
    assert out["erros_recorrentes"][0]["titulo"] == "Erro de sinal na distributiva"
    assert out["recomendacoes"][0]["prioridade"] == 1
    # o prompt enviado contém os pareceres do professor
    sent = json.dumps(fake.responses.calls[0], ensure_ascii=False)
    assert "Errou o sinal na distributiva." in sent


def test_gerar_insight_avaliacao_json_invalido_levanta():
    fake = _FakeClient("isto não é json")
    orig = insights.client
    insights.client = fake
    try:
        try:
            gerar_insight_avaliacao({"exam_title": "P"}, _reviews_fixture())
            raise AssertionError("deveria ter levantado ValueError")
        except ValueError:
            pass
    finally:
        insights.client = orig


def test_consolidado_calcula_evolucao_em_python():
    llm_out = {
        "resumo_executivo": "Turma evoluiu.",
        "erros_persistentes": [{"titulo": "Distributiva", "avaliacoes": ["Prova 1", "Prova 2"], "tendencia": "melhorando"}],
        "recomendacoes": [],
        "topicos": [],
        "alunos_atencao": [],
        "destaques_positivos": [],
        "erros_recorrentes": [],
    }
    fake = _FakeClient(json.dumps(llm_out, ensure_ascii=False))
    orig = insights.client
    insights.client = fake
    try:
        out = gerar_insight_consolidado(
            {"class_name": "3A", "subject_name": "Matemática"},
            [
                {
                    "exam_application_id": "app-1",
                    "exam_title": "Prova 1",
                    "gerado_em": "2026-07-01T10:00:00+00:00",
                    "insight_json": {"metricas": {"media": 5.0}, "resumo_executivo": "..."},
                },
                {
                    "exam_application_id": "app-2",
                    "exam_title": "Prova 2",
                    "gerado_em": "2026-07-10T10:00:00+00:00",
                    "insight_json": {"metricas": {"media": 6.5}, "resumo_executivo": "..."},
                },
            ],
        )
    finally:
        insights.client = orig

    assert [e["media"] for e in out["evolucao"]] == [5.0, 6.5]
    assert out["evolucao"][0]["exam_title"] == "Prova 1"
    assert out["erros_persistentes"][0]["tendencia"] == "melhorando"


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for fn in fns:
        fn()
        print(f"PASS  {fn.__name__}")
    print(f"\nAll {len(fns)} test(s) passed.")
