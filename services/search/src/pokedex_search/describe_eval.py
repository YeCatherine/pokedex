"""Runs Describe it with a real local model over the hand-written visual queries and writes the results.

    uv run python -m pokedex_search.describe_eval --llm ollama:qwen3:1.7b [--source hand]

Measures, per query: whether an answer came back grounded, whether it cites
the expected species, latency and tokens. Writes evals/results/describe-rag.{json,md}.
"""

from __future__ import annotations

import argparse
import json
import statistics
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from . import describe
from .gateway.providers import client_for

ROOT = Path(__file__).resolve().parents[2]
QUERIES = ROOT / "evals" / "visual_queries.jsonl"
OUT = ROOT / "evals" / "results"


def pct(values: list[float], p: float) -> float:
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, int(p / 100 * len(ordered)))], 1) if ordered else 0.0


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--llm", required=True, help="provider:model, e.g. ollama:qwen3:1.7b")
    parser.add_argument(
        "--source", default="hand", help="query source to run (hand, template, typo, fragment, all)"
    )
    args = parser.parse_args()

    provider, _, model = args.llm.partition(":")
    source, entries = describe.load()
    d = describe.Describer(source, entries, answerer=describe.Answerer(provider, model, client_for(provider)))
    cases = [json.loads(line) for line in QUERIES.read_text().splitlines() if line.strip()]
    if args.source != "all":
        cases = [c for c in cases if c["source"] == args.source]

    rows = []
    for c in cases:
        result = d.describe(c["q"])
        a = result.answer
        rows.append(
            {
                "q": c["q"],
                "expected": c["expected"],
                "retrieved_top5": [h.name for h in result.hits[:5]],
                "status": result.answer_status,
                "answer": a.text if a else None,
                "cited": a.cited if a else [],
                "cites_expected": bool(a and c["expected"] in a.cited),
                "first_cited_is_expected": bool(a and a.cited and a.cited[0] == c["expected"]),
                "latency_ms": a.latency_ms if a else None,
                "input_tokens": a.input_tokens if a else None,
                "output_tokens": a.output_tokens if a else None,
            }
        )

    n = len(rows)
    answered = [r for r in rows if r["status"] == "ok"]
    latencies = [r["latency_ms"] for r in answered]
    summary = {
        "when": datetime.now(UTC).isoformat(timespec="seconds"),
        "model": args.llm,
        "index": source,
        "queries": n,
        "status": dict(Counter(r["status"] for r in rows)),
        "grounded_rate": round(len(answered) / n, 3),
        "retrieval_r5": round(sum(r["expected"] in r["retrieved_top5"] for r in rows) / n, 3),
        "answer_cites_expected": round(sum(r["cites_expected"] for r in rows) / n, 3),
        "answer_first_is_expected": round(sum(r["first_cited_is_expected"] for r in rows) / n, 3),
        "latency_ms": {"p50": pct(latencies, 50), "p95": pct(latencies, 95)},
        "tokens_mean": {
            "input": round(statistics.mean(r["input_tokens"] for r in answered), 1) if answered else 0,
            "output": round(statistics.mean(r["output_tokens"] for r in answered), 1) if answered else 0,
        },
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "describe-rag.json").write_text(json.dumps({"summary": summary, "rows": rows}, indent=2) + "\n")
    s = summary
    md = "\n".join(
        [
            "# Describe it: grounded answers from a local model",
            "",
            f"{s['when'][:10]}, {s['model']} through Ollama on this Mac, index `{s['index']}`, "
            f"{s['queries']} hand-written queries (`{args.source}`).",
            "",
            "| Measure | Value |",
            "| --- | --- |",
            f"| Retrieval recall@5 (what the model reads) | {s['retrieval_r5']:.0%} |",
            f"| Answers returned (passed the grounding check) | {s['grounded_rate']:.0%} |",
            f"| Answer cites the expected species | {s['answer_cites_expected']:.0%} |",
            f"| Answer cites it first | {s['answer_first_is_expected']:.0%} |",
            f"| Answer latency p50 / p95 | {s['latency_ms']['p50']} / {s['latency_ms']['p95']} ms |",
            f"| Mean tokens in / out | {s['tokens_mean']['input']} / {s['tokens_mean']['output']} |",
            f"| Status counts | {', '.join(f'{k} {v}' for k, v in sorted(s['status'].items()))} |",
            "",
            "An answer is dropped (status `ungrounded`) when it cites a species it was not shown or",
            "names another catalogue species in its text; the hits are still returned. One run, no retries.",
            "",
        ]
    )
    (OUT / "describe-rag.md").write_text(md)
    print(md)


if __name__ == "__main__":
    main()
