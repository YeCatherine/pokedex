"""evals/golden/*.json and data/decision-model.json: the Rust port's targets, kept equal to this code."""

import json
import math

from pokedex_search import corpus
from pokedex_search.evals import ROOT, load_cases
from pokedex_search.gateway.decision import DecisionModel
from pokedex_search.golden import MODEL_PATH, REAL_CORPUS, real_questions, rerank_requests, top10
from pokedex_search.search import Searcher


def test_golden_answers_match_the_current_python_search():
    golden = json.loads((ROOT / "golden" / "top10.json").read_text())
    searcher = Searcher(corpus.load())
    assert [g["q"] for g in golden] == [c.q for c in load_cases()]
    stale = []
    for g in golden:
        result = searcher.search(g["q"], 10)
        if [h.name for h in result.hits] != g["names"] or result.parsed.model_dump() != g["parsed"]:
            stale.append(g["q"])
    assert stale == [], "regenerate with: uv run python -m pokedex_search.golden"


def test_golden_answers_over_the_real_catalogue_match_the_current_python_search():
    golden = json.loads((ROOT / "golden" / "top10-real.json").read_text())
    fresh = top10(Searcher(corpus.load(REAL_CORPUS)), real_questions())
    assert golden == fresh, "regenerate with: uv run python -m pokedex_search.golden"


# The decision model's port (services/search-rs/src/decision.rs) runs these weights and must
# reproduce these decisions; retraining here without regenerating fails below.


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= 1e-9 * max(1.0, abs(a), abs(b))


def test_decision_weights_match_the_current_python_model():
    model = DecisionModel(corpus.load())
    exported = json.loads(MODEL_PATH.read_text())
    fresh = model.export()
    head = ("name", "ngram_range", "classes", "needs_llm")
    assert [exported[k] for k in head] == [fresh[k] for k in head]
    assert all(_close(a, b) for a, b in zip(exported["intercept"], fresh["intercept"], strict=True))
    assert exported["features"].keys() == fresh["features"].keys()
    moved = [
        g
        for g, row in fresh["features"].items()
        if not all(_close(a, b) for a, b in zip(row, exported["features"][g], strict=True))
    ]
    assert moved == [], "regenerate with: uv run python -m pokedex_search.golden"


def test_golden_decisions_match_the_current_python_model():
    golden = json.loads((ROOT / "golden" / "decisions.json").read_text())
    model = DecisionModel(corpus.load())
    assert [g["q"] for g in golden] == [c.q for c in load_cases()]
    stale = []
    for g in golden:
        d = model.decide(g["q"])
        probabilities = model.probabilities(g["q"])
        same = (d.intent, d.confidence) == (g["intent"], g["confidence"]) and all(
            _close(probabilities[c], p) for c, p in g["probabilities"].items()
        )
        if not same:
            stale.append(g["q"])
    assert stale == [], "regenerate with: uv run python -m pokedex_search.golden"


def test_golden_rerank_requests_match_the_current_contract():
    golden = json.loads((ROOT / "golden" / "rerank.json").read_text())
    catalogue = corpus.load()
    fresh = rerank_requests(Searcher(catalogue), DecisionModel(catalogue))
    assert golden == fresh, "regenerate with: uv run python -m pokedex_search.golden"
    # Every describe question that has candidates to order is in it.
    assert len(golden) >= 10


def test_the_exported_formula_reproduces_predict_proba():
    """What the ports implement (docstring of DecisionModel.export), computed here from the export."""
    model = DecisionModel(corpus.load())
    export = model.export()
    low, high = export["ngram_range"]
    for case in load_cases()[::7]:
        counts: dict[str, int] = {}
        for word in case.q.lower().split():
            w = f" {word} "
            for n in range(low, high + 1):
                grams = [w[i : i + n] for i in range(max(1, len(w) - n + 1))]
                for g in grams:
                    if g in export["features"]:
                        counts[g] = counts.get(g, 0) + 1
                if len(w) <= n:  # a short word counts once, as the whole word
                    break
        x = {g: (1 + math.log(c)) * export["features"][g][0] for g, c in counts.items()}
        norm = math.sqrt(sum(v * v for v in x.values())) or 1.0
        z = [
            b + sum(v / norm * export["features"][g][1 + k] for g, v in x.items())
            for k, b in enumerate(export["intercept"])
        ]
        top = max(z)
        e = [math.exp(v - top) for v in z]
        mine = [v / sum(e) for v in e]
        want = model.probabilities(case.q)
        assert all(_close(a, want[c]) for a, c in zip(mine, export["classes"], strict=True)), case.q
