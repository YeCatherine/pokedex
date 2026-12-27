"""Index and query time of the Python search at both catalogue sizes, in process, hashing embedder.

uv run python evals/catalogue_size.py   # writes evals/results/catalogue-size.md
"""

from __future__ import annotations

import os
import platform
import statistics
import time
from datetime import date
from pathlib import Path

from pokedex_search import corpus
from pokedex_search.evals import load_cases
from pokedex_search.golden import REAL_CORPUS
from pokedex_search.search import Searcher

OUT = Path(__file__).parent / "results" / "catalogue-size.md"
BUILDS, ROUNDS = 7, 3


def millis(run) -> float:
    start = time.perf_counter()
    run()
    return (time.perf_counter() - start) * 1000


def measure(path: Path | None) -> tuple[int, float, float, float]:
    creatures = corpus.load(path)
    index = statistics.median(millis(lambda: Searcher(creatures)) for _ in range(BUILDS))
    searcher = Searcher(creatures)
    questions = [c.q for c in load_cases()]
    for q in questions[:20]:
        searcher.search(q, 10)
    times = [millis(lambda q=q: searcher.search(q, 10)) for _ in range(ROUNDS) for q in questions]
    cuts = statistics.quantiles(times, n=100, method="inclusive")
    return len(creatures), index, cuts[49], cuts[98]


def main() -> None:
    load = os.getloadavg()[0]
    rows = [measure(None), measure(REAL_CORPUS)]
    lines = [
        "# Search time by catalogue size",
        "",
        f"Measured on {date.today()} by `python evals/catalogue_size.py`: {platform.machine()} "
        f"{platform.system()}, Python {platform.python_version()}, in process, hashing embedder, no model. "
        f"Index is the median of {BUILDS} builds; queries are the 142 eval questions, "
        f"{ROUNDS} rounds after a warm-up. "
        "The questions were written for the 30 offline creatures, so this measures time, not quality. "
        f"1-minute load average {load:.2f} at the start, {os.getloadavg()[0]:.2f} at the end.",
        "",
        "| Creatures | Index ms | Query p50 ms | Query p99 ms |",
        "|---|---|---|---|",
        *(f"| {n:,} | {index:.1f} | {p50:.2f} | {p99:.2f} |" for n, index, p50, p99 in rows),
        "",
    ]
    OUT.write_text("\n".join(lines))
    print("\n".join(lines))


if __name__ == "__main__":
    main()
