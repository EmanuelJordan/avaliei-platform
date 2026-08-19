"""Testes das funções puras do FINALIZE manual: validação de completude
(nota + parecer obrigatórios em TODAS as questões) e montagem das linhas de
`question_reviews` para o sync com o Supabase.
Roda sem pytest:  python tests/test_finalize_validation.py"""

import os
import sys

os.environ.setdefault("OPENAI_API_KEY", "test-dummy-key")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from main import _validar_completude, _build_question_review_rows  # noqa: E402


def _questao(id_questao, numero, nota=None, parecer=None, feedback=None, tipo="discursiva", item=None):
    return {
        "id_questao": id_questao,
        "numero": numero,
        "item_label": item,
        "tipo_questao": tipo,
        "valor_maximo": 2.0,
        "ia": {"transcricao": "..."},
        "final": {
            "nota_final": nota,
            "parecer": parecer,
            "feedback_professor": feedback,
            "ajustada": nota is not None,
            "revisor_id": "prof-1" if nota is not None else None,
            "revisado_em": "2026-07-13T12:00:00+00:00" if nota is not None else None,
        },
    }


def test_completa_sem_pendencias():
    questoes = [
        _questao("q1", 1, nota=2.0, parecer="Acertou o raciocínio todo."),
        _questao("q2", 2, nota=0.0, parecer="Errou o sinal na distributiva.", tipo="multipla_escolha"),
    ]
    assert _validar_completude(questoes) == []


def test_falta_nota_e_parecer():
    questoes = [
        _questao("q1", 1),  # sem nada
        _questao("q2", 2, nota=1.0),  # sem parecer
        _questao("q3", 3, parecer="Só parecer, sem nota."),  # sem nota
    ]
    pend = _validar_completude(questoes)
    by_id = {p["id_questao"]: p["faltando"] for p in pend}
    assert by_id["q1"] == ["nota", "parecer"]
    assert by_id["q2"] == ["parecer"]
    assert by_id["q3"] == ["nota"]


def test_parecer_vazio_ou_espacos_conta_como_faltando():
    questoes = [_questao("q1", 1, nota=1.0, parecer="   ")]
    pend = _validar_completude(questoes)
    assert pend and pend[0]["faltando"] == ["parecer"]


def test_feedback_professor_legado_vale_como_parecer():
    """Resultados antigos gravaram o texto em `feedback_professor`."""
    questoes = [_questao("q1", 1, nota=1.0, feedback="Feedback antigo do professor.")]
    assert _validar_completude(questoes) == []


def test_nota_zero_nao_e_pendencia():
    questoes = [_questao("q1", 1, nota=0.0, parecer="Em branco.")]
    assert _validar_completude(questoes) == []


def test_build_rows_shape_e_fallback():
    payload = {
        "id_escola": "esc-1",
        "id_professor": "prof-1",
        "exam_application_id": "app-1",
        "id_aluno": "alu-1",
    }
    ctx = {"class_id": "cls-1", "subject_id": "sub-1", "exam_instance_id": "inst-1"}
    questoes = [
        _questao("q1", 1, nota=2.0, parecer="Muito bem resolvida.", item="a"),
        _questao("q2", 2, nota=0.5, feedback="Legado no feedback.", tipo="multipla_escolha"),
    ]
    rows = _build_question_review_rows(payload, ctx, questoes, "phys_abc", finalizado=True)

    assert len(rows) == 2
    r1, r2 = rows
    assert r1["school_id"] == "esc-1"
    assert r1["class_id"] == "cls-1"
    assert r1["subject_id"] == "sub-1"
    assert r1["exam_application_id"] == "app-1"
    assert r1["exam_instance_id"] == "inst-1"
    assert r1["exam_question_id"] == "q1"
    assert r1["student_id"] == "alu-1"
    assert r1["teacher_id"] == "prof-1"
    assert r1["submission_id"] == "phys_abc"
    assert r1["question_number"] == 1
    assert r1["item_label"] == "a"
    assert r1["tipo_questao"] == "discursiva"
    assert r1["nota"] == 2.0
    assert r1["valor_maximo"] == 2.0
    assert r1["parecer"] == "Muito bem resolvida."
    assert r1["finalizado"] is True
    # fallback: parecer ausente usa feedback_professor legado
    assert r2["parecer"] == "Legado no feedback."
    assert r2["tipo_questao"] == "multipla_escolha"


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for fn in fns:
        fn()
        print(f"PASS  {fn.__name__}")
    print(f"\nAll {len(fns)} test(s) passed.")
