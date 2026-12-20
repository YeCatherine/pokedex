"""Evals for an uploaded catalogue: the invented outdoor-gear shop in data/samples/.

uv run python -m pokedex_search.catalogues.evals                     # exit 1 below the thresholds
uv run python -m pokedex_search.catalogues.evals --ablate            # what each part adds
uv run python -m pokedex_search.catalogues.evals --llm ollama:qwen3:1.7b   # model answers, checked

The questions (evals/custom/outdoor-gear.jsonl) were labelled from the CSV
itself, not from this service: filters and superlatives by a separate
script over the rows, descriptions by hand. Retrieval is scored with the
same recall@5 and MRR as the creature evals (`evals.score`). Every answer
is also put through the grounding check; facts answers must always pass.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from .. import evals
from ..describe import Answerer
from ..gateway.providers import client_for
from ..search import Options
from .answer import SYSTEM, CatalogueAnswerer
from .index import CatalogueIndex
from .store import CatalogueStore

ROOT = Path(__file__).resolve().parents[3]
SAMPLE = ROOT / "data" / "samples" / "outdoor-gear.csv"
CASES = ROOT / "evals" / "custom" / "outdoor-gear.jsonl"
THRESHOLDS = ROOT / "evals" / "custom" / "thresholds.json"


def sample_index(options: Options | None = None) -> CatalogueIndex:
    held = CatalogueStore().add("outdoor-gear", SAMPLE.read_text())
    if options is None:
        return held.index
    return CatalogueIndex(held.id, held.name, held.mapping, held.index.items, options=options)


def answers(index: CatalogueIndex, cases: list[evals.Case], model: Answerer | None = None) -> dict:
    """How many answers pass the grounding check, which source wrote them, and model latency."""
    writer = CatalogueAnswerer(index, model=model)
    statuses: dict[str, int] = {}
    grounded = sources_model = 0
    latencies: list[float] = []
    for case in cases:
        result = index.search(case.q, k=10)
        start = time.perf_counter()
        answer, status = writer.answer(case.q, result)
        latencies.append((time.perf_counter() - start) * 1000)
        statuses[status] = statuses.get(status, 0) + 1
        if answer is None:
            continue
        top = [index.by_id[h.id] for h in result.hits[: writer.context]]
        _, ok = writer._checked(result, top, answer.text, answer.cited)
        grounded += ok
        sources_model += answer.source == "model"
    ordered = sorted(latencies)
    return {
        "answers_grounded": round(grounded / len(cases), 4),
        "model_answers": sources_model,
        "statuses": statuses,
        "p50_ms": round(ordered[len(ordered) // 2], 1),
        "p95_ms": round(ordered[min(len(ordered) - 1, int(0.95 * len(ordered)))], 1),
    }


def report(options: Options | None = None) -> dict:
    index = sample_index(options)
    cases = evals.load_cases(CASES)
    return {**evals.score(index, cases), **answers(index, cases)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ablate", action="store_true")
    parser.add_argument("--llm", default="", help="provider:model, e.g. ollama:qwen3:1.7b")
    parser.add_argument("--json", type=Path)
    args = parser.parse_args(argv)
    thresholds = json.loads(THRESHOLDS.read_text())
    if args.ablate:
        print(f"{'configuration':<16} {'recall@5':>9} {'MRR':>7}")
        for name, options in evals.ABLATIONS.items():
            r = evals.score(sample_index(options), evals.load_cases(CASES))
            print(f"{name:<16} {r['recall_at_5']:>9.3f} {r['mrr']:>7.3f}")
        return 0
    if args.llm:
        provider, _, name = args.llm.partition(":")
        model = Answerer(provider, name, client_for(provider), system=SYSTEM, context_label="Items")
        r = answers(sample_index(), evals.load_cases(CASES), model)
        print(json.dumps(r, indent=1))
        if args.json:
            args.json.write_text(json.dumps({"llm": args.llm, **r}, indent=1))
        return 0
    r = report()
    print(
        f"{r['cases']} cases  recall@5 {r['recall_at_5']:.3f}  MRR {r['mrr']:.3f}  "
        f"answers grounded {r['answers_grounded']:.3f}"
    )
    for kind, k in r["by_kind"].items():
        print(f"  {kind:<16} {k['cases']:>3}  recall@5 {k['recall_at_5']:.3f}  MRR {k['mrr']:.3f}")
    for f in r["failures"]:
        print(f"  miss {f['id']}: {f['q']!r} expected {f['expected']} got {f['got']}")
    if args.json:
        args.json.write_text(json.dumps(r, indent=1))
    problems = evals.gate(r, thresholds)
    for p in problems:
        print(f"FAIL {p}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
