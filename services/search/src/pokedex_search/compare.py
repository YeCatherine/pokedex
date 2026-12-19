"""Run the same eval set against several embedding providers and write one comparison table.

uv run python -m pokedex_search.compare hashing ollama:nomic-embed-text llamacpp:nomic-embed-text

Writes evals/results/providers.json and providers.md: quality (recall@5, MRR,
and the paraphrase kind), query latency p50/p99 (embedding + search, measured
here), memory of the model as the serving process reports it, and cost.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import statistics
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from . import corpus
from .evals import ROOT, load_cases, score
from .gateway.decision import DecisionModel
from .gateway.openai_compat import ProviderError
from .gateway.providers import DEFAULT_URLS, embedder_from_spec, reranker_from_spec
from .search import Searcher, SearchResult

RESULTS = ROOT / "results"


@dataclass
class TimedSearcher:
    inner: Searcher

    def __post_init__(self) -> None:
        self.latencies: list[float] = []
        self.calls: list = []

    def search(self, query: str, k: int = 10) -> SearchResult:
        start = time.perf_counter()
        try:
            result = self.inner.search(query, k)
        finally:
            self.latencies.append((time.perf_counter() - start) * 1000)
        if result.llm is not None:
            self.calls.append(result.llm)
        return result


def percentile(values: list[float], p: float) -> float:
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round(p / 100 * (len(ordered) - 1))))
    return round(ordered[index], 2)


def memory_mb(spec: str) -> str:
    """What the serving process holds for the model; 'in-process' for the built-in embedder."""
    provider, _, model = spec.partition(":")
    if provider in ("", "hashing"):
        return "in-process"
    if provider == "ollama":
        base = (DEFAULT_URLS["ollama"][1]).removesuffix("/v1")
        try:
            loaded = httpx.get(f"{base}/api/ps", timeout=5).json().get("models", [])
        except httpx.HTTPError:
            return "unknown"
        wanted = model.split(":")[0]
        size = next((m.get("size") for m in loaded if m.get("name", "").split(":")[0] == wanted), None)
        return f"{size / 2**20:.0f} (ollama /api/ps)" if size else "unknown"
    if provider in DEFAULT_URLS:
        # llama.cpp memory-maps its weights (Metal unified memory), so RSS alone under-reports:
        # report the GGUF file it loaded too. Others: the RSS of the process on the port.
        var, default = DEFAULT_URLS[provider]
        base = os.environ.get(var) or default
        port = str(urlsplit(base).port or 80)

        def sh(*cmd: str) -> str:
            return subprocess.run(list(cmd), capture_output=True, text=True).stdout.strip()

        pids = sh("lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN", "-t").split()
        rss = sum(int(out) for pid in pids if (out := sh("ps", "-o", "rss=", "-p", pid)))
        if provider != "llamacpp":
            return f"{rss / 1024:.0f} RSS ({provider} process)" if rss else "unknown"
        try:
            path = httpx.get(f"{base.removesuffix('/v1')}/props", timeout=5).json().get("model_path", "")
            size = Path(path).stat().st_size / 2**20 if path else 0
        except (httpx.HTTPError, OSError, ValueError):
            size = 0
        return f"{size:.0f} file + {rss / 1024:.0f} RSS (llama-server)"
    return "not measured"


def run(spec: str, rerank: str = "") -> dict:
    catalogue, cases = corpus.load(), load_cases()
    # The first call may load the model (about 30 s cold here); the warm-up absorbs it.
    embedder = embedder_from_spec(spec, timeout_s=300)
    reranker = reranker_from_spec(rerank, timeout_s=300)
    start = time.perf_counter()
    searcher = Searcher(
        catalogue, embedder=embedder, router=DecisionModel(catalogue) if reranker else None, reranker=reranker
    )
    index_ms = (time.perf_counter() - start) * 1000
    searcher.search("warm up", 5)
    searcher.search("a sneaky attack from the dark", 5)
    timed = TimedSearcher(searcher)
    report = score(timed, cases)  # type: ignore[arg-type]
    calls = timed.calls
    costs = [c.cost_usd for c in calls if c.cost_usd is not None]
    return {
        "provider": spec + (f" + rerank {rerank}" if rerank else ""),
        "llm_calls": len(calls),
        "llm_errors": sum(1 for c in calls if c.error),
        "llm_input_tokens": sum(c.input_tokens for c in calls),
        "llm_output_tokens": sum(c.output_tokens for c in calls),
        "llm_p50_ms": percentile([c.latency_ms for c in calls if not c.error], 50) if calls else None,
        "llm_cost_usd": round(sum(costs), 6) if costs else 0.0,
        "recall_at_5": report["recall_at_5"],
        "mrr": report["mrr"],
        "paraphrase_recall_at_5": report["by_kind"]["paraphrase"]["recall_at_5"],
        "effect_recall_at_5": report["by_kind"]["effect"]["recall_at_5"],
        "p50_ms": percentile(timed.latencies, 50),
        "p99_ms": percentile(timed.latencies, 99),
        "mean_ms": round(statistics.fmean(timed.latencies), 2),
        "index_ms": round(index_ms, 1),
        "memory_mb": memory_mb(spec) + (f"; reranker {memory_mb(rerank)}" if rerank else ""),
        "cost_usd_per_1k_queries": 0.0,
        "cases": report["cases"],
    }


def table(rows: list[dict]) -> str:
    head = (
        "| Provider | recall@5 | MRR | paraphrase recall@5 | effect recall@5 | p50 ms | p99 ms "
        "| memory MB | LLM calls (tokens in/out) | cost |\n|---|---|---|---|---|---|---|---|---|---|\n"
    )
    return head + "".join(
        f"| `{r['provider']}` | {r['recall_at_5']:.3f} | {r['mrr']:.3f} | {r['paraphrase_recall_at_5']:.3f} "
        f"| {r['effect_recall_at_5']:.3f} | {r['p50_ms']} | {r['p99_ms']} | {r['memory_mb']} "
        f"| {_calls(r)} | {_cost(r)} |\n"
        for r in rows
    )


def _calls(r: dict) -> str:
    if not r["llm_calls"]:
        return "—"
    errors = f", {r['llm_errors']} failed" if r["llm_errors"] else ""
    return f"{r['llm_calls']} ({r['llm_input_tokens']}/{r['llm_output_tokens']}{errors})"


def _cost(r: dict) -> str:
    return "$0 (local)" if not r["llm_cost_usd"] else f"${r['llm_cost_usd']:.4f}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("providers", nargs="+")
    parser.add_argument("--rerank", action="append", default=[], help="also run each provider with it")
    parser.add_argument("--out", type=Path, default=RESULTS / "providers")
    args = parser.parse_args(argv)
    rows, failed = [], []
    runs = [(spec, "") for spec in args.providers]
    runs += [(spec, rerank) for rerank in args.rerank for spec in args.providers]
    for spec, rerank in runs:
        try:
            rows.append(run(spec, rerank))
            print(json.dumps(rows[-1]))
        except ProviderError as e:
            failed.append({"provider": f"{spec} {rerank}".strip(), "error": str(e)})
            print(f"SKIP {spec} {rerank}: {e}", file=sys.stderr)
    machine = f"{platform.machine()} {platform.system()} {platform.release()}"
    machine += f", Python {platform.python_version()}"
    args.out.parent.mkdir(parents=True, exist_ok=True)
    result = {"machine": machine, "rows": rows, "failed": failed}
    args.out.with_suffix(".json").write_text(json.dumps(result, indent=1))
    cases = rows[0]["cases"] if rows else 0
    args.out.with_suffix(".md").write_text(
        f"Measured by `python -m pokedex_search.compare` on {machine}; {cases} eval cases, "
        "latency = embedding the query + search, one query at a time after a warm-up.\n\n" + table(rows)
    )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
