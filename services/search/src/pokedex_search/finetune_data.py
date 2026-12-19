"""Training data for fine-tuning a small re-ranker, in the exact prompt format the service sends.

uv run python -m pokedex_search.finetune_data finetune/data/rerank.jsonl

One example per (move, phrasing) for moves fewer than 8 creatures know (a move
every candidate knows teaches nothing about ranking): the question describes what the move does,
the candidates are the top 8 the search finds without a model, and the
answer ranks every creature that knows the move first. Questions are built
from the catalogue's move effects with phrasings the evals do not use (a test
checks no example question equals an eval question).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from . import corpus
from .gateway.rerank import SYSTEM, Candidate, prompt
from .search import Searcher

PHRASINGS = (
    "an attack where it {effect}",
    "which creature has a move that {effect}",
    "a technique that {effect}",
    "something that {effect}",
    "find me the one that {effect}",
)


def examples(top: int = 8) -> list[dict]:
    catalogue = corpus.load()
    by_name = {c.name: c for c in catalogue}
    searcher = Searcher(catalogue)
    moves = {m.name: m for c in catalogue for m in c.moves}
    out = []
    for move in sorted(moves.values(), key=lambda m: m.name):
        knows = [c.name for c in catalogue if move.name in {m.name for m in c.moves}]
        if len(knows) >= top:  # every candidate would be right: nothing to learn about ranking
            continue
        effect = move.effect.rstrip(".").lower()
        for phrasing in PHRASINGS:
            question = phrasing.format(effect=effect)
            found = [h.name for h in searcher.search(question, top).hits]
            # Every right answer is among the candidates, even when retrieval missed it.
            missing = [n for n in knows if n not in found]
            names = missing + found[: top - len(missing)] if missing else found
            ranking = [n for n in names if n in knows] + [n for n in names if n not in knows]
            candidates = [Candidate(n, by_name[n].text()) for n in names]
            out.append(
                {
                    "messages": [
                        {"role": "system", "content": SYSTEM},
                        {"role": "user", "content": prompt(question, candidates)},
                        {"role": "assistant", "content": json.dumps({"ranking": ranking})},
                    ],
                    "question": question,
                    "relevant": knows,
                }
            )
    return out


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    path = Path(argv[0] if argv else "finetune/data/rerank.jsonl")
    path.parent.mkdir(parents=True, exist_ok=True)
    rows = examples()
    path.write_text("".join(json.dumps(r) + "\n" for r in rows))
    print(f"{len(rows)} examples -> {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
