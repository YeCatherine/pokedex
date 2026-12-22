"""One table, every provider on this machine: retrieval and answer quality, latency, tokens, cost.

    uv run python evals/report.py                    # every provider that answers here
    uv run python evals/report.py --offline          # hashing + facts writer only (CI)
    uv run python evals/report.py --rerank ollama:qwen3:1.7b

Runs the existing suites, nothing new is graded here:

* retrieval: `pokedex_search.evals.score` over evals/queries.jsonl for each embedder
  (optionally with the routed re-ranker), timed per query like `pokedex_search.compare`;
* answers: the smart-search answer writers of `pokedex_search.answer` (the facts writer
  and a local model) over the same questions, each answer put through `answer.grounded`.

Providers whose server is not running are listed as "not run" with the reason; the
hosted provider is listed as "not run: paid" and never called. Writes markdown
(evals/results/providers.md by default), optionally JSON, and exits 1 when a retrieval
row falls below evals/thresholds.json (the same gate as `python -m pokedex_search.evals`).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import platform
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

from pokedex_search import answer as answers
from pokedex_search import corpus, describe, evals
from pokedex_search.compare import TimedSearcher, memory_mb
from pokedex_search.gateway.decision import DecisionModel
from pokedex_search.gateway.openai_compat import ProviderError
from pokedex_search.gateway.prices import PER_MILLION
from pokedex_search.gateway.providers import DEFAULT_URLS, client_for, embedder_from_spec, reranker_from_spec
from pokedex_search.search import Searcher

RESULTS = evals.ROOT / "results"
EMBEDDERS = [
    "hashing",
    "ollama:all-minilm",
    "ollama:nomic-embed-text",
    "transformersjs:Xenova/all-MiniLM-L6-v2",
    "llamacpp:nomic-embed-text",
]
WRITERS = ["facts", "ollama:qwen3:1.7b"]
#: Hosted providers the gateway supports: listed, never called (a run costs money).
HOSTED = [("rerank", "anthropic:claude-opus-5-5")]
#: Above this 1-minute load average, latency numbers are flagged as measured under load.
BUSY_LOAD = 40.0


# --- maths -------------------------------------------------------------------------------


def percentile(values: list[float], p: float) -> float | None:
    """Nearest-rank percentile: the smallest value with at least p % of the sample at or below it."""
    if not values:
        return None
    ordered = sorted(values)
    rank = max(1, math.ceil(p / 100 * len(ordered)))
    return ordered[min(rank, len(ordered)) - 1]


def rate(part: int, whole: int) -> float | None:
    """part / whole, or None when nothing was measured (not 0 %)."""
    return part / whole if whole else None


def per_query(total: float, queries: int) -> float | None:
    return total / queries if queries else None


def _ms(values: list[float], p: float) -> float | None:
    v = percentile(values, p)
    return None if v is None else round(v, 2)


# --- availability --------------------------------------------------------------------------


def available(spec: str) -> tuple[bool, str]:
    """Whether a provider can run here, and if not, why (shown in the table)."""
    if spec in ("", "hashing", "facts"):
        return True, ""
    provider, _, model = spec.partition(":")
    if provider == "anthropic":
        return False, "not run: paid"
    if provider not in DEFAULT_URLS:
        return False, f"unknown provider {provider!r}"
    var, default = DEFAULT_URLS[provider]
    base = (os.environ.get(var) or default).rstrip("/")
    try:
        if provider == "ollama":
            tags = httpx.get(f"{base.removesuffix('/v1')}/api/tags", timeout=5).json().get("models", [])
            names = {m.get("name", "") for m in tags}
            if model not in names and f"{model}:latest" not in names:
                return False, f"model {model} not pulled"
        else:
            httpx.get(f"{base}/models", timeout=5).raise_for_status()
    except (httpx.HTTPError, ValueError):
        return False, f"server not reachable at {base}"
    return True, ""


# --- suites --------------------------------------------------------------------------------


def _row(job: str, provider: str, status: str = "run", **values) -> dict:
    row = dict.fromkeys(
        (
            "recall_at_5",
            "mrr",
            "grounded_rate",
            "fallback_rate",
            "cites_relevant_rate",
            "p50_ms",
            "p95_ms",
            "p99_ms",
            "memory",
            "input_tokens_per_query",
            "output_tokens_per_query",
            "cost_per_query_usd",
            "queries",
        )
    )
    row.update(job=job, provider=provider, status=status, **values)
    return row


def retrieval_row(spec: str, rerank: str, catalogue, cases) -> dict:
    """`evals.score` for one embedder (and re-ranker), with per-query latency, tokens and cost."""
    embedder = embedder_from_spec(spec, timeout_s=300)
    reranker = reranker_from_spec(rerank, timeout_s=300)
    searcher = Searcher(
        catalogue, embedder=embedder, router=DecisionModel(catalogue) if reranker else None, reranker=reranker
    )
    # Warm-up (model load), not counted; the same two queries as pokedex_search.compare.
    searcher.search("warm up", 5)
    searcher.search("a sneaky attack from the dark", 5)
    timed = TimedSearcher(searcher)
    scored = evals.score(timed, cases)  # type: ignore[arg-type]
    n, calls = scored["cases"], timed.calls
    return _row(
        "retrieval + rerank" if rerank else "retrieval",
        spec + (f" + rerank {rerank}" if rerank else ""),
        recall_at_5=scored["recall_at_5"],
        mrr=scored["mrr"],
        p50_ms=_ms(timed.latencies, 50),
        p95_ms=_ms(timed.latencies, 95),
        p99_ms=_ms(timed.latencies, 99),
        memory=_memory(spec, rerank),
        llm_calls=len(calls),
        llm_errors=sum(1 for c in calls if c.error),
        input_tokens_per_query=per_query(sum(c.input_tokens for c in calls), n) if calls else None,
        output_tokens_per_query=per_query(sum(c.output_tokens for c in calls), n) if calls else None,
        cost_per_query_usd=per_query(sum(c.cost_usd or 0.0 for c in calls), n),
        queries=n,
    )


def answer_row(spec: str, catalogue, cases) -> dict:
    """The smart-search answer suite for one writer: facts, or a local model checked by `grounded`."""
    searcher = Searcher(catalogue)
    model = None
    if spec != "facts":
        provider, _, name = spec.partition(":")
        model = describe.Answerer(
            provider,
            name,
            client_for(provider, timeout_s=300),
            system=answers.SYSTEM,
            context_label="Facts",
        )
    writer = answers.SearchAnswerer(catalogue, model=model)
    by_name = {c.name: c for c in catalogue}
    if model is not None:  # warm-up (model load), not counted
        writer.answer(cases[0].q, searcher.search(cases[0].q, 10))
    before = (model.client.stats.input_tokens, model.client.stats.output_tokens) if model else (0, 0)
    latencies, answered, grounded, fell_back, relevant, errors = [], 0, 0, 0, 0, 0
    for case in cases:
        result = searcher.search(case.q, 10)
        start = time.perf_counter()
        text, status = writer.answer(case.q, result)
        latencies.append((time.perf_counter() - start) * 1000)
        if text is None:
            continue
        answered += 1
        relevant += bool(set(text.cited) & set(case.relevant))
        if model is None:
            # The facts writer is the fallback; it must pass the same check a model answer does.
            top = [by_name[h.name] for h in result.hits[: writer.context] if h.name in by_name]
            names, numbers = answers.question_terms(result.parsed)
            grounded += answers.grounded(text.text, text.cited, top, writer.names, names, numbers)
        elif text.source == "model":
            grounded += 1
        else:
            fell_back += 1
            errors += status not in ("ok", "ungrounded")
    n = len(cases)
    tin = model.client.stats.input_tokens - before[0] if model else 0
    tout = model.client.stats.output_tokens - before[1] if model else 0
    return _row(
        "answer",
        spec,
        grounded_rate=rate(grounded, answered),
        fallback_rate=rate(fell_back, answered) if model else None,
        provider_errors=errors,
        cites_relevant_rate=rate(relevant, answered),
        p50_ms=_ms(latencies, 50),
        p95_ms=_ms(latencies, 95),
        p99_ms=_ms(latencies, 99),
        memory=_memory("" if spec == "facts" else spec),
        input_tokens_per_query=per_query(tin, n) if model else None,
        output_tokens_per_query=per_query(tout, n) if model else None,
        cost_per_query_usd=0.0,  # local models and the facts writer: $0 (hardware not counted)
        queries=n,
    )


def _memory(spec: str, rerank: str = "") -> str:
    """What the serving processes hold once the run is over (models still loaded), in MB."""
    held = memory_mb(spec)
    return f"{held} + {memory_mb(rerank)}" if rerank else held


def hosted_rows() -> list[dict]:
    rows = []
    for job, spec in HOSTED:
        model = spec.partition(":")[2]
        price = PER_MILLION.get(model)
        note = f"list ${price[0]:.2f} / ${price[1]:.2f} per 1M tokens in/out" if price else "no listed price"
        rows.append(_row(job, spec, "not run: paid", note=note))
    return rows


def gate_failures(rows: list[dict], thresholds: dict) -> list[str]:
    """`evals.gate` on every retrieval row that ran."""
    return [
        f"{r['provider']}: {problem}"
        for r in rows
        if r["job"].startswith("retrieval") and r["status"] == "run"
        for problem in evals.gate(r, thresholds)
    ]


# --- markdown ------------------------------------------------------------------------------


def _f(value, digits: int = 3) -> str:
    return "—" if value is None else f"{value:.{digits}f}"


def _pct(value) -> str:
    return "—" if value is None else f"{value * 100:.1f}%"


def _tokens(r: dict) -> str:
    if r["input_tokens_per_query"] is None:
        return "—"
    return f"{r['input_tokens_per_query']:.1f} / {r['output_tokens_per_query']:.1f}"


def _cost(r: dict) -> str:
    if r["status"] != "run":
        return r.get("note", "—")
    if not r["cost_per_query_usd"]:
        return "$0 (local)"
    return f"${r['cost_per_query_usd']:.6f}"


def _status(r: dict) -> str:
    calls = r.get("llm_calls")
    if r["status"] != "run" or not calls:
        return r["status"]
    failed = f", {r['llm_errors']} failed" if r.get("llm_errors") else ""
    return f"run, {calls} model calls{failed}"


def command_line(argv: list[str]) -> str:
    """The command as run, with file paths cut to their names (no local paths in the report)."""
    return " ".join(["python evals/report.py", *(Path(a).name if os.path.isabs(a) else a for a in argv)])


def _load(load) -> str:
    return " / ".join(f"{x:.2f}" for x in load)


def render(rows: list[dict], meta: dict, failures: list[str] = ()) -> str:
    lines = ["# Providers: one eval run, every provider on this machine", ""]
    if meta.get("date"):
        lines.append(
            f"Run on {meta['date']} on {meta.get('machine', 'this machine')} by `{meta.get('command', '')}`."
        )
    lines.append(
        f"Machine load average (1 / 5 / 15 min): {_load(meta['load_start'])} at the start, "
        f"{_load(meta['load_end'])} at the end."
    )
    if max(meta["load_start"][0], meta["load_end"][0]) > BUSY_LOAD:
        lines.append(
            f"The 1-minute load was above {BUSY_LOAD:.0f}: latencies were measured on a busy machine "
            "and are higher than on an idle one."
        )
    lines += [
        "",
        "| Job | Provider | Status | recall@5 | MRR | grounded | fell back to facts | cites relevant "
        "| p50 ms | p95 ms | p99 ms | memory MB | tokens in / out per query | cost per query | queries |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        lines.append(
            f"| {r['job']} | `{r['provider']}` | {_status(r)} | {_f(r['recall_at_5'])} | {_f(r['mrr'])} "
            f"| {_pct(r['grounded_rate'])} | {_pct(r['fallback_rate'])} | {_pct(r['cites_relevant_rate'])} "
            f"| {_f(r['p50_ms'], 2)} | {_f(r['p95_ms'], 2)} | {_f(r['p99_ms'], 2)} | {r['memory'] or '—'} "
            f"| {_tokens(r)} | {_cost(r)} "
            f"| {r['queries'] if r['queries'] is not None else '—'} |"
        )
    thresholds = meta.get("thresholds", {})
    lines += [
        "",
        f"Gate (`{meta.get('thresholds_path', 'evals/thresholds.json')}` on every retrieval row: "
        + ", ".join(f"{k} ≥ {v}" for k, v in thresholds.items())
        + "):",
    ]
    lines += [f"- FAIL {f}" for f in failures] or ["- PASS"]
    lines += ["", "How to read it and rerun it: evals/README.md.", ""]
    return "\n".join(lines)


# --- CLI -----------------------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--offline", action="store_true", help="hashing embedder + facts writer only")
    parser.add_argument("--embedders", nargs="*", default=None, help=f"default: {' '.join(EMBEDDERS)}")
    parser.add_argument("--writers", nargs="*", default=None, help=f"default: {' '.join(WRITERS)}")
    parser.add_argument("--rerank", action="append", default=[], help="also run each embedder with it")
    parser.add_argument("--thresholds", type=Path, default=None, help="default: evals/thresholds.json")
    parser.add_argument("--out", type=Path, default=RESULTS / "providers.md")
    parser.add_argument("--json", type=Path, default=None)
    args = parser.parse_args(argv)

    embedders = ["hashing"] if args.offline else (args.embedders if args.embedders is not None else EMBEDDERS)
    writers = ["facts"] if args.offline else (args.writers if args.writers is not None else WRITERS)
    reranks = [] if args.offline else args.rerank
    thresholds_path = args.thresholds or evals.ROOT / "thresholds.json"
    thresholds = json.loads(thresholds_path.read_text())

    load_start = os.getloadavg()
    catalogue, cases = corpus.load(), evals.load_cases()
    rows: list[dict] = []
    jobs = [("retrieval", e, "") for e in embedders]
    jobs += [("retrieval", e, rr) for rr in reranks for e in embedders]
    jobs += [("answer", w, "") for w in writers]
    for job, spec, rerank in jobs:
        label = spec + (f" + rerank {rerank}" if rerank else "")
        missing = ""
        for s in (spec, rerank):
            ok, why = available(s) if s else (True, "")
            if not ok:
                missing = why
                break
        if missing:
            status = missing if missing.startswith("not run") else f"not run: {missing}"
            rows.append(_row("retrieval + rerank" if rerank else job, label, status))
        else:
            try:
                rows.append(
                    retrieval_row(spec, rerank, catalogue, cases)
                    if job == "retrieval"
                    else answer_row(spec, catalogue, cases)
                )
            except ProviderError as e:
                rows.append(_row(job, label, f"not run: {e.kind}"))
        print(json.dumps(rows[-1]), file=sys.stderr)
    rows += hosted_rows()
    failures = gate_failures(rows, thresholds)

    meta = {
        "date": datetime.now(UTC).strftime("%Y-%m-%d"),
        "machine": f"{platform.machine()} {platform.system()} {platform.release()}, "
        f"Python {platform.python_version()}",
        "command": command_line(argv if argv is not None else sys.argv[1:]),
        "load_start": load_start,
        "load_end": os.getloadavg(),
        "thresholds": thresholds,
        "thresholds_path": thresholds_path.name if args.thresholds else "evals/thresholds.json",
    }
    text = render(rows, meta, failures)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(text)
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps({**meta, "rows": rows, "failures": failures}, indent=1))
    print(text)
    for f in failures:
        print(f"FAIL {f}", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
