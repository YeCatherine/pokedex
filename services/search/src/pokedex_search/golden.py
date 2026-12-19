"""Top-10 answers of this implementation for every eval question: the parity target for other ports.

uv run python -m pokedex_search.golden   # writes evals/golden/top10.json
"""

from __future__ import annotations

import json
import sys

from . import corpus
from .evals import ROOT, load_cases
from .search import Searcher


def main() -> int:
    searcher = Searcher(corpus.load())
    rows = []
    for case in load_cases():
        result = searcher.search(case.q, 10)
        rows.append(
            {
                "q": case.q,
                "names": [h.name for h in result.hits],
                "parsed": result.parsed.model_dump(),
            }
        )
    out = ROOT / "golden" / "top10.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(rows, indent=1) + "\n")
    print(f"{len(rows)} answers -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
