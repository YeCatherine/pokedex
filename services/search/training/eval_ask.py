"""Score models on the Ask task: the 142 eval questions, question -> filter JSON.

  uv run python -m training.eval_ask --out <results.json> rules ollama:qwen3:1.7b ollama:pokedex-ask-lora

Each spec is `rules` (the service's own parser, `pokedex_search.query.parse`)
or `<provider>:<model>` called through the Model Gateway's OpenAI-compatible
client (`gateway.providers.client_for`), the way the service calls models:
temperature 0, thinking off (`reasoning_effort: none`), no JSON mode, so the
valid-JSON rate measures the model, not a grammar. `<provider>:<model>@fewshot`
adds worked examples from the training data (never eval questions) before
the question: the prompt-only alternative to fine-tuning.

`--timing <n>` also times n questions per Ollama model through Ollama's native
API, which reports load, prompt and generation time apart: on a shared
machine the wall-clock latency includes reloading a model another process
evicted, the native timing does not.

Per configuration: exact-filter accuracy (every field equal to the gold
filter), valid-JSON rate, latency p50/p95 with 95% intervals, per-kind counts.
"""

from __future__ import annotations

import argparse
import json
import platform
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

from pokedex_search import corpus
from pokedex_search.gateway.openai_compat import ProviderError
from pokedex_search.gateway.providers import client_for
from pokedex_search.query import parse

from . import ask, build_data

ROOT = Path(__file__).resolve().parents[1]
EVALS = ROOT / "evals" / "queries.jsonl"
MAX_TOKENS = 256


def cases() -> list[dict]:
    return [json.loads(line) for line in EVALS.read_text().splitlines() if line.strip()]


def rules_filter(question: str, catalogue) -> dict:
    """The rule parser's answer in the Ask task's fields (its leftover `text` is not a filter)."""
    return ask.normalize(parse(question, catalogue).model_dump(exclude={"text"}))


def score(label: str, results: list[dict]) -> dict:
    row = ask.Row(
        label=label,
        n=len(results),
        exact=sum(r["exact"] for r in results),
        valid=sum(r["valid"] for r in results),
        latencies_ms=[r["latency_ms"] for r in results],
    ).as_dict()
    kinds: dict[str, list[int]] = {}
    for r in results:
        kinds.setdefault(r["kind"], [0, 0])
        kinds[r["kind"]][0] += r["exact"]
        kinds[r["kind"]][1] += 1
    row["by_kind"] = {k: {"exact": v[0], "n": v[1]} for k, v in sorted(kinds.items())}
    row["tokens"] = {
        "input": sum(r.get("input_tokens", 0) for r in results),
        "output": sum(r.get("output_tokens", 0) for r in results),
    }
    return row


def run_rules(catalogue, todo: list[dict]) -> list[dict]:
    out = []
    for case in todo:
        start = time.perf_counter()
        got = rules_filter(case["q"], catalogue)
        ms = (time.perf_counter() - start) * 1000
        gold = ask.gold(case)
        out.append(
            {"id": case["id"], "kind": case["kind"], "q": case["q"], "gold": gold, "reply": None,
             "parsed": got, "valid": True, "exact": got == gold, "latency_ms": ms}
        )  # fmt: skip
    return out


FEWSHOT_KINDS = (
    "name",
    "typo",
    "type",
    "two-types",
    "move",
    "effect",
    "evolution",
    "superlative",
    "composite",
)


def fewshot(catalogue) -> list[dict]:
    """One worked example per kind, from the fixture training data, as earlier chat turns."""
    card = ask.card(catalogue)
    train = [e for e in build_data.build()["train"] if e["source"] == "fixtures"]
    turns: list[dict] = []
    for kind in FEWSHOT_KINDS:
        example = next(e for e in train if e["kind"] == kind)
        turns += ask.messages(example["question"], card, example["filter"])[1:]
    return turns


def chat(question: str, catalogue, examples: list[dict] | None = None) -> list[dict]:
    system, user = ask.messages(question, ask.card(catalogue))
    return [system, *(examples or []), user]


def run_model(spec: str, catalogue, todo: list[dict], timeout_s: float = 120.0, client=None) -> list[dict]:
    provider, model = spec.split(":", 1)
    model, _, variant = model.partition("@")
    client = client or client_for(provider, timeout_s=timeout_s)
    examples = fewshot(catalogue) if variant == "fewshot" else None

    def call(question: str) -> dict:
        body = {
            "model": model,
            "messages": chat(question, catalogue, examples),
            "temperature": 0,
            "reasoning_effort": "none",
            "max_tokens": MAX_TOKENS,
        }
        return client.post("/chat/completions", body)

    call("warm-up: load the model")  # not timed: the first call loads the weights
    out = []
    for case in todo:
        gold = ask.gold(case)
        start = time.perf_counter()
        try:
            data = call(case["q"])
            error = None
        except ProviderError as e:
            data, error = None, e.kind
        ms = (time.perf_counter() - start) * 1000
        reply = data["choices"][0]["message"].get("content") or "" if data else ""
        got = ask.parse_reply(reply) if data else None
        usage = (data or {}).get("usage") or {}
        out.append(
            {
                "id": case["id"],
                "kind": case["kind"],
                "q": case["q"],
                "gold": gold,
                "reply": reply,
                "parsed": got,
                "valid": got is not None,
                "exact": got == gold,
                "latency_ms": ms,
                "error": error,
                "input_tokens": int(usage.get("prompt_tokens") or 0),
                "output_tokens": int(usage.get("completion_tokens") or 0),
            }
        )
        print(f"{spec} {case['id']}: {'ok ' if got == gold else 'bad'} {ms:7.0f} ms", file=sys.stderr)
    return out


def native_timing(spec: str, catalogue, todo: list[dict], base_url: str = "http://127.0.0.1:11434") -> dict:
    """Ollama's own timings for the same requests: load, prompt and generation apart (ms)."""
    import httpx

    model, _, variant = spec.split(":", 1)[1].partition("@")
    examples = fewshot(catalogue) if variant == "fewshot" else None
    rows = []
    with httpx.Client(base_url=base_url, timeout=180) as http:
        for case in todo:
            body = {
                "model": model,
                "messages": chat(case["q"], catalogue, examples),
                "stream": False,
                "think": False,
                "options": {"temperature": 0, "num_predict": MAX_TOKENS},
            }
            data = http.post("/api/chat", json=body).json()
            rows.append(
                {
                    "id": case["id"],
                    "load_ms": data.get("load_duration", 0) / 1e6,
                    "prompt_ms": data.get("prompt_eval_duration", 0) / 1e6,
                    "generate_ms": data.get("eval_duration", 0) / 1e6,
                    "output_tokens": data.get("eval_count", 0),
                }
            )
    compute = [r["prompt_ms"] + r["generate_ms"] for r in rows]
    return {
        "label": spec,
        "n": len(rows),
        "compute_p50_ms": ask.percentile(compute, 50),
        "compute_p50_ci95": ask.bootstrap(compute, 50),
        "compute_p95_ms": ask.percentile(compute, 95),
        "compute_p95_ci95": ask.bootstrap(compute, 95),
        "reloads": sum(1 for r in rows if r["load_ms"] > 500),
        "mean_output_tokens": sum(r["output_tokens"] for r in rows) / len(rows),
        "rows": rows,
    }


def markdown(rows: list[dict]) -> str:
    def ci(pair, fmt):
        return f"{fmt(pair[0])}–{fmt(pair[1])}"

    pct = lambda x: f"{x * 100:.1f}%"  # noqa: E731
    ms = lambda x: f"{x:,.0f}"  # noqa: E731
    lines = [
        "| Configuration | exact filter | 95% CI | valid JSON | 95% CI | p50 ms (95% CI) | p95 ms (95% CI) |",
        "|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        lines.append(
            f"| `{r['label']}` | {r['exact']}/{r['n']} ({pct(r['exact_rate'])}) | {ci(r['exact_ci95'], pct)} "
            f"| {r['valid']}/{r['n']} ({pct(r['valid_rate'])}) | {ci(r['valid_ci95'], pct)} "
            f"| {ms(r['p50_ms'])} ({ci(r['p50_ci95'], ms)}) | {ms(r['p95_ms'])} ({ci(r['p95_ci95'], ms)}) |"
        )
    kinds = sorted({k for r in rows for k in r["by_kind"]})
    lines += ["", "| Kind | n | " + " | ".join(f"`{r['label']}`" for r in rows) + " |"]
    lines.append("|---|---|" + "---|" * len(rows))
    for k in kinds:
        n = rows[0]["by_kind"][k]["n"]
        lines.append(f"| {k} | {n} | " + " | ".join(str(r["by_kind"][k]["exact"]) for r in rows) + " |")
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("specs", nargs="+")
    parser.add_argument("--out", type=Path, required=True, help="raw results (JSON), kept out of the repo")
    parser.add_argument("--limit", type=int, default=None, help="first N questions only (a smoke run)")
    parser.add_argument(
        "--timing", type=int, default=0, help="also time N questions per Ollama model natively"
    )
    args = parser.parse_args(argv)
    catalogue = corpus.load()
    todo = cases()[: args.limit]
    report = {
        "started": datetime.now(UTC).isoformat(timespec="seconds"),
        "machine": f"{platform.machine()} {platform.system()} {platform.release()}, "
        f"Python {platform.python_version()}",
        "questions": len(todo),
        "rows": [],
        "results": {},
    }
    for spec in args.specs:
        results = run_rules(catalogue, todo) if spec == "rules" else run_model(spec, catalogue, todo)
        report["results"][spec] = results
        report["rows"].append(score(spec, results))
        args.out.write_text(json.dumps(report, indent=1))
    if args.timing:
        sample = todo[:: max(1, len(todo) // args.timing)][: args.timing]
        report["native_timing"] = [
            native_timing(spec, catalogue, sample) for spec in args.specs if spec.startswith("ollama:")
        ]
        for t in report["native_timing"]:
            print(
                f"{t['label']}: prompt+generate p50 {t['compute_p50_ms']:.0f} ms {t['compute_p50_ci95']}, "
                f"p95 {t['compute_p95_ms']:.0f} ms; {t['reloads']}/{t['n']} calls reloaded the model; "
                f"{t['mean_output_tokens']:.1f} output tokens"
            )
    report["finished"] = datetime.now(UTC).isoformat(timespec="seconds")
    args.out.write_text(json.dumps(report, indent=1))
    print(markdown(report["rows"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
