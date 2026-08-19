"""Testes das funções puras de correção de múltipla escolha (resposta única e
checkbox com crédito parcial). Roda sem pytest:  python tests/test_mc_grading.py

Define um OPENAI_API_KEY fictício antes de importar `corrector`, pois o módulo
instancia `OpenAI()` no carregamento (não faz chamada de rede)."""

import os
import sys

os.environ.setdefault("OPENAI_API_KEY", "test-dummy-key")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pipeline.corrector import _correct_letters, _mc_fraction, _parse_mc_answer_key  # noqa: E402


def test_correct_letters():
    assert _correct_letters("a") == ["a"]
    assert _correct_letters("a,c") == ["a", "c"]
    assert _correct_letters("A, C ") == ["a", "c"]
    assert _correct_letters("") == []


def test_parse_mc_answer_key_single_and_multi():
    correta, opts = _parse_mc_answer_key("CORRETA:b\nA) um\nB) dois\nC) tres")
    assert correta == "b"
    assert [l for l, _ in opts] == ["a", "b", "c"]

    correta_m, _ = _parse_mc_answer_key("CORRETA:a,c\nA) um\nB) dois\nC) tres")
    assert correta_m == "a,c"


def test_mc_fraction_single():
    certas = {"a"}
    assert _mc_fraction(certas, {"a"}) == 1.0          # acertou
    assert _mc_fraction(certas, {"b"}) == 0.0          # errou
    assert _mc_fraction(certas, set()) == 0.0          # em branco


def test_mc_fraction_multi_partial_credit():
    certas = {"a", "c"}
    assert _mc_fraction(certas, {"a", "c"}) == 1.0     # todas certas
    assert _mc_fraction(certas, {"a"}) == 0.5          # metade
    assert _mc_fraction(certas, {"a", "b"}) == 0.0     # 1 certa - 1 errada
    assert _mc_fraction(certas, {"a", "c", "d"}) == 0.5  # 2 certas - 1 errada
    assert _mc_fraction(certas, {"b", "d"}) == 0.0     # nenhuma certa, piso 0
    assert _mc_fraction(certas, set()) == 0.0          # em branco


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for fn in fns:
        fn()
        print(f"PASS  {fn.__name__}")
    print(f"\nAll {len(fns)} test(s) passed.")
