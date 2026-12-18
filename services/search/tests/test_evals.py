"""The eval gate: the full system passes, and a worse search fails it."""

import json

import pytest

from pokedex_search import evals
from pokedex_search.search import Options, Searcher

THRESHOLDS = json.loads((evals.ROOT / "thresholds.json").read_text())


@pytest.fixture(scope="module")
def cases():
    return evals.load_cases()


def test_there_are_at_least_100_cases_with_answers(cases):
    assert len(cases) >= 100
    assert all(c.relevant for c in cases)


def test_the_full_system_passes_the_gate(catalogue, cases):
    assert evals.gate(evals.score(Searcher(catalogue), cases), THRESHOLDS) == []


@pytest.mark.parametrize(
    "worse",
    [
        Options(vector=False, parser=False, fuzzy_names=False),
        Options(parser=False),
        Options(lexical=False, parser=False, fuzzy_names=False),
    ],
    ids=["lexical only", "no parser", "vector only"],
)
def test_a_worse_search_fails_the_gate(catalogue, cases, worse):
    assert evals.gate(evals.score(Searcher(catalogue, options=worse), cases), THRESHOLDS) != []


def test_the_cli_exits_non_zero_below_thresholds(tmp_path, monkeypatch):
    strict = tmp_path / "evals"
    strict.mkdir()
    (strict / "queries.jsonl").write_text((evals.ROOT / "queries.jsonl").read_text())
    (strict / "thresholds.json").write_text(json.dumps({"recall_at_5": 1.01}))
    monkeypatch.setattr(evals, "ROOT", strict)
    assert evals.main([]) == 1
