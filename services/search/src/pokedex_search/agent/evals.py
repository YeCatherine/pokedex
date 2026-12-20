"""Agent evals: run evals/agent_tasks.jsonl and fail below evals/agent_thresholds.json.

uv run python -m pokedex_search.agent.evals                          # the rules planner (offline)
uv run python -m pokedex_search.agent.evals --llm ollama:qwen3:1.7b  # tool calls by a local model

A task passes when the run ends as expected: a refusal for the right reason,
or a grounded answer whose citations include the expected creatures, whose
text includes the expected values, after calling at least the expected
tools. Writes evals/results/agent-<planner>.json and .md.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from .. import corpus
from ..gateway.providers import client_for
from ..metrics import percentile
from ..search import Searcher
from .loop import Agent, AgentLimits
from .planner import ModelPlanner

ROOT = Path(__file__).resolve().parents[3] / "evals"
TASKS = ROOT / "agent_tasks.jsonl"
THRESHOLDS = ROOT / "agent_thresholds.json"


@dataclass
class Task:
    id: str
    question: str
    expect: dict


def load_tasks(path: Path = TASKS) -> list[Task]:
    return [Task(**json.loads(line)) for line in path.read_text().splitlines() if line.strip()]


def check(task: Task, events: list[tuple[str, dict]]) -> list[str]:
    """Why the run missed (empty when it passed)."""
    e = task.expect
    final = events[-1][1] if events and events[-1][0] == "final" else None
    if final is None:
        return ["no final event"]
    misses = []
    if e["status"] == "refused":
        if final["answer_status"] != "refused":
            misses.append(f"expected a refusal, got {final['answer_status']}")
        elif final["refusal"]["reason"] != e["refusal"]:
            misses.append(f"refused as {final['refusal']['reason']}, expected {e['refusal']}")
        return misses
    answer = final["answer"]
    if final["answer_status"] == "refused" or answer is None:
        return [f"no answer ({final['answer_status']})"]
    called = {p["tool"] for k, p in events if k == "tool_call"}
    missing_tools = [t for t in e.get("tools", []) if t not in called]
    if missing_tools:
        misses.append(f"did not call {', '.join(missing_tools)}")
    cited = set(answer["cited"])
    if not set(e.get("cited", [])) <= cited:
        misses.append(f"cited {sorted(cited)}, expected {e['cited']}")
    if e.get("cited_any") and not cited & set(e["cited_any"]):
        misses.append(f"cited none of {e['cited_any']}")
    for value in e.get("contains", []):
        if value not in answer["text"]:
            misses.append(f"answer lacks {value!r}")
    return misses


def run_eval(agent: Agent, tasks: list[Task]) -> dict:
    rows, latencies = [], []
    statuses: Counter[str] = Counter()
    sources: Counter[str] = Counter()
    stopped: Counter[str] = Counter()
    calls = tokens = 0
    for task in tasks:
        start = time.perf_counter()
        events = list(agent.run(task.question))
        ms = round((time.perf_counter() - start) * 1000, 2)
        latencies.append(ms)
        final = events[-1][1]
        misses = check(task, events)
        statuses[final["answer_status"]] += 1
        if final["answer"]:
            sources[final["answer"]["source"]] += 1
        if final["stopped_by"]:
            stopped[final["stopped_by"]] += 1
        calls += final["steps"]
        tokens += final["usage"]["input_tokens"] + final["usage"]["output_tokens"]
        rows.append(
            {
                "id": task.id,
                "passed": not misses,
                "misses": misses,
                "status": final["answer_status"],
                "fallback": final["fallback"],
                "tools": [p["tool"] for k, p in events if k == "tool_call"],
                "ms": ms,
            }
        )
    passed = sum(1 for r in rows if r["passed"])
    planner = "model" if agent.model is not None else "rules"
    return {
        "planner": planner,
        "model": f"{agent.model.provider}:{agent.model.model}" if agent.model else None,
        "limits": agent.limits.as_dict(),
        "tasks": len(tasks),
        "passed": passed,
        "pass_rate": round(passed / len(tasks), 4) if tasks else 0.0,
        "by_status": dict(sorted(statuses.items())),
        "answer_sources": dict(sorted(sources.items())),
        "stopped_by": dict(sorted(stopped.items())),
        "tool_calls_per_task": round(calls / len(tasks), 2) if tasks else 0.0,
        "tokens": tokens,
        "latency_ms": {"p50": percentile(latencies, 50), "p95": percentile(latencies, 95)},
        "results": rows,
    }


def markdown(report: dict) -> str:
    lines = [
        f"# Agent evals: {report['planner']}" + (f" ({report['model']})" if report["model"] else ""),
        "",
        f"Passed {report['passed']}/{report['tasks']} ({report['pass_rate']:.0%}); "
        f"latency p50 {report['latency_ms']['p50']} ms, p95 {report['latency_ms']['p95']} ms; "
        f"{report['tool_calls_per_task']} tool calls per task; {report['tokens']} model tokens.",
        "",
        f"Final status: {report['by_status']}. Answer written by: {report['answer_sources']}.",
        "",
        "| task | passed | status | tools | ms | misses |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for r in report["results"]:
        lines.append(
            f"| {r['id']} | {'yes' if r['passed'] else 'no'} | {r['status']} | {' → '.join(r['tools'])} "
            f"| {r['ms']} | {'; '.join(r['misses'])} |"
        )
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--llm", default="", help="provider:model for the model planner, e.g. ollama:qwen3:1.7b"
    )
    parser.add_argument("--no-write", action="store_true")
    args = parser.parse_args(argv)
    catalogue = corpus.load()
    limits = AgentLimits(max_time_ms=60_000) if args.llm else AgentLimits()
    model = None
    if args.llm:
        provider, _, name = args.llm.partition(":")
        model = ModelPlanner(provider, name, client_for(provider, timeout_s=60))
    agent = Agent(catalogue, Searcher(catalogue), model=model, limits=limits)
    report = run_eval(agent, load_tasks())
    if not args.no_write:
        out = ROOT / "results" / f"agent-{report['planner']}"
        out.with_suffix(".json").write_text(json.dumps(report, indent=2) + "\n")
        out.with_suffix(".md").write_text(markdown(report))
    print(markdown(report))
    threshold = json.loads(THRESHOLDS.read_text())["pass_rate"]
    if report["planner"] == "rules" and report["pass_rate"] < threshold:
        print(f"pass rate {report['pass_rate']} is below {threshold}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
