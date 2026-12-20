"""The eval gate for an uploaded catalogue: the invented outdoor-gear shop passes, a worse search fails."""

import json

import pytest

from pokedex_search import evals
from pokedex_search.catalogues import evals as catalogue_evals
from pokedex_search.search import Options

THRESHOLDS = json.loads(catalogue_evals.THRESHOLDS.read_text())


@pytest.fixture(scope="module")
def cases():
    return evals.load_cases(catalogue_evals.CASES)


def test_there_are_at_least_25_labelled_questions_about_items_in_the_file(cases):
    names = {i.name for i in catalogue_evals.sample_index().items}
    assert len(cases) >= 25
    assert all(c.relevant and set(c.relevant) <= names for c in cases)
    assert len({c.kind for c in cases}) >= 6


def test_the_sample_is_original_and_sized_for_a_demo():
    index = catalogue_evals.sample_index()
    assert 40 <= len(index.items) <= 80


def test_the_full_pipeline_passes_the_gate():
    report = catalogue_evals.report()
    assert evals.gate(report, THRESHOLDS) == []
    assert report["answers_grounded"] == 1.0


@pytest.mark.parametrize(
    "worse",
    [
        Options(vector=False, parser=False, fuzzy_names=False),
        Options(parser=False),
        Options(lexical=False, parser=False, fuzzy_names=False),
    ],
    ids=["lexical only", "no parser", "vector only"],
)
def test_a_worse_search_fails_the_gate(worse):
    assert evals.gate(catalogue_evals.report(worse), THRESHOLDS) != []


def test_the_cli_exits_non_zero_below_thresholds(tmp_path, monkeypatch):
    strict = tmp_path / "thresholds.json"
    strict.write_text(json.dumps({"recall_at_5": 1.01}))
    monkeypatch.setattr(catalogue_evals, "THRESHOLDS", strict)
    assert catalogue_evals.main([]) == 1
    monkeypatch.setattr(
        catalogue_evals, "THRESHOLDS", catalogue_evals.ROOT / "evals" / "custom" / "thresholds.json"
    )
    assert catalogue_evals.main([]) == 0
