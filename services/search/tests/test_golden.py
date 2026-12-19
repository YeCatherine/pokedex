"""evals/golden/top10.json is what the Rust port must reproduce; it must match this code."""

import json

from pokedex_search import corpus
from pokedex_search.evals import ROOT, load_cases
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
