"""Retrieval evals: run evals/queries.jsonl and fail below evals/thresholds.json.

uv run python -m pokedex_search.evals            # full system, exit 1 below thresholds
uv run python -m pokedex_search.evals --ablate   # what each part adds (no gate)
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from . import corpus
from .search import Options, Searcher

ROOT = Path(__file__).resolve().parents[2] / "evals"


@dataclass
class Case:
    id: str
    kind: str
    q: str
    relevant: list[str]


def load_cases(path: Path | None = None) -> list[Case]:
    path = path or ROOT / "queries.jsonl"
    return [Case(**json.loads(line)) for line in path.read_text().splitlines() if line.strip()]


def score(searcher: Searcher, cases: list[Case], k: int = 5) -> dict:
    per_kind: dict[str, list[tuple[float, float]]] = defaultdict(list)
    failures = []
    for case in cases:
        names = [h.name for h in searcher.search(case.q, k=10).hits]
        relevant = set(case.relevant)
        found = len(relevant & set(names[:k]))
        recall = found / min(len(relevant), k)
        rr = next((1 / (i + 1) for i, n in enumerate(names) if n in relevant), 0.0)
        per_kind[case.kind].append((recall, rr))
        if recall < 1:
            failures.append({"id": case.id, "q": case.q, "expected": case.relevant, "got": names[:k]})
    every = [m for ms in per_kind.values() for m in ms]
    mean = lambda xs: round(sum(xs) / len(xs), 4) if xs else 0.0  # noqa: E731
    return {
        "cases": len(every),
        "recall_at_5": mean([r for r, _ in every]),
        "mrr": mean([rr for _, rr in every]),
        "by_kind": {
            kind: {
                "cases": len(ms),
                "recall_at_5": mean([r for r, _ in ms]),
                "mrr": mean([rr for _, rr in ms]),
            }
            for kind, ms in sorted(per_kind.items())
        },
        "failures": failures,
    }


ABLATIONS = {
    "full": Options(),
    "lexical only": Options(vector=False, parser=False, fuzzy_names=False),
    "vector only": Options(lexical=False, parser=False, fuzzy_names=False),
    "no parser": Options(parser=False),
    "no fuzzy names": Options(fuzzy_names=False),
}


def gate(report: dict, thresholds: dict) -> list[str]:
    return [
        f"{metric} {report[metric]} is below {minimum}"
        for metric, minimum in thresholds.items()
        if report[metric] < minimum
    ]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ablate", action="store_true")
    parser.add_argument("--json", type=Path)
    args = parser.parse_args(argv)
    catalogue, cases = corpus.load(), load_cases()
    thresholds = json.loads((ROOT / "thresholds.json").read_text())
    if args.ablate:
        rows = {name: score(Searcher(catalogue, options=o), cases) for name, o in ABLATIONS.items()}
        print(f"{'configuration':<16} {'recall@5':>9} {'MRR':>7}")
        for name, r in rows.items():
            print(f"{name:<16} {r['recall_at_5']:>9.3f} {r['mrr']:>7.3f}")
        if args.json:
            args.json.write_text(
                json.dumps(
                    {n: {k: v for k, v in r.items() if k != "failures"} for n, r in rows.items()}, indent=1
                )
            )
        return 0
    report = score(Searcher(catalogue), cases)
    print(f"{report['cases']} cases  recall@5 {report['recall_at_5']:.3f}  MRR {report['mrr']:.3f}")
    for kind, r in report["by_kind"].items():
        print(f"  {kind:<12} {r['cases']:>3}  recall@5 {r['recall_at_5']:.3f}  MRR {r['mrr']:.3f}")
    for f in report["failures"][:15]:
        print(f"  miss {f['id']}: {f['q']!r} expected {f['expected']} got {f['got']}")
    if args.json:
        args.json.write_text(json.dumps(report, indent=1))
    problems = gate(report, thresholds)
    for p in problems:
        print(f"FAIL {p}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
