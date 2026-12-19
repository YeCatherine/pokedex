"""Runs smart-search answers over the 142 search questions and writes the results.

    uv run python -m pokedex_search.answer_eval [--llm ollama:qwen3:1.7b]

Without --llm it measures the facts writer only. With --llm it measures how
often the local model's answer passes the grounding check (citations are hits,
no other creature named, every number in the facts), how often the facts
answer had to stand in, latency and tokens. Writes evals/results/search-rag.{json,md}.
"""

from __future__ import annotations

import argparse
import json
import platform
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from . import answer as answers
from . import corpus, describe
from .gateway.providers import client_for
from .search import Searcher

ROOT = Path(__file__).resolve().parents[2]
QUERIES = ROOT / "evals" / "queries.jsonl"
OUT = ROOT / "evals" / "results"


def pct(values: list[float], p: float) -> float:
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, int(p / 100 * len(ordered)))], 1) if ordered else 0.0


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--llm", default="", help="provider:model, e.g. ollama:qwen3:1.7b")
    args = parser.parse_args()

    catalogue = corpus.load()
    searcher = Searcher(catalogue)
    model = None
    if args.llm:
        provider, _, name = args.llm.partition(":")
        model = describe.Answerer(
            provider, name, client_for(provider), system=answers.SYSTEM, context_label="Facts"
        )
    writer = answers.SearchAnswerer(catalogue, model=model)
    cases = [json.loads(line) for line in QUERIES.read_text().splitlines() if line.strip()]
    rows = []
    for case in cases:
        result = searcher.search(case["q"], 10)
        text, status = writer.answer(case["q"], result)
        rows.append(
            {
                "id": case["id"],
                "kind": case["kind"],
                "q": case["q"],
                "status": status,
                "source": text.source if text else None,
                "text": text.text if text else None,
                "cited": text.cited if text else [],
                "relevant_cited": bool(text and set(text.cited) & set(case["relevant"])),
                "latency_ms": text.latency_ms if text and text.source == "model" else None,
                "tokens": (text.input_tokens, text.output_tokens)
                if text and text.source == "model"
                else None,
            }
        )
    answered = [r for r in rows if r["text"]]
    by_model = [r for r in answered if r["source"] == "model"]
    statuses = Counter(r["status"] for r in rows)
    latencies = [r["latency_ms"] for r in by_model]
    summary = {
        "date": datetime.now(UTC).strftime("%Y-%m-%d"),
        "machine": f"{platform.machine()} {platform.system()} {platform.release()}",
        "writer": args.llm or "facts",
        "questions": len(rows),
        "answered": len(answered),
        "model_answers_used": len(by_model),
        "fell_back_to_facts": len(answered) - len(by_model) if model else 0,
        "statuses": dict(statuses),
        "cites_a_relevant_creature": sum(r["relevant_cited"] for r in answered),
        "latency_ms_p50": pct(latencies, 50),
        "latency_ms_p95": pct(latencies, 95),
        "input_tokens_mean": round(sum(r["tokens"][0] for r in by_model) / len(by_model), 1)
        if by_model
        else 0,
        "output_tokens_mean": round(sum(r["tokens"][1] for r in by_model) / len(by_model), 1)
        if by_model
        else 0,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    slug = "facts" if not model else args.llm.replace(":", "-").replace("/", "-")
    (OUT / f"search-rag-{slug}.json").write_text(json.dumps({"summary": summary, "rows": rows}, indent=1))
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
