"""In-memory metrics for the Ops page: how fast, how often the model answer is used, what it costs.

A bounded ring buffer of the last `capacity` requests, held in this process
only. Nothing personal is kept: no question text, no hits, no answer text. A
record is the route, the question's length, the time each stage took, which
writer produced the answer (model or facts) and why, the model's provider and
name, its token counts and cost, and an error kind when there was one.

`summary()` turns the window into what an operator reads: p50 and p95 per
stage, requests by route, the fallback rate (a model was asked but the facts
answer was served), the error rate, and tokens and cost per request.
"""

from __future__ import annotations

import math
import threading
import time
from collections import Counter, deque
from collections.abc import Callable
from dataclasses import dataclass, field

from .gateway.telemetry import call_cost

#: Stages a request can time, in the order the Ops page lists them.
STAGES = ("retrieval", "first_token", "answer", "total")
#: Answer statuses that mean no fallback happened ("refused": the agent's guard said no, no model ran).
NOT_FALLBACK = frozenset({"ok", "no-matches", "not-asked", "off", "pending", "stopped", "refused"})
#: Statuses that are a failed model call (the provider errored), counted as errors.
PROVIDER_ERRORS = frozenset({"timeout", "unavailable", "malformed"})
DEFAULT_CAPACITY = 500


@dataclass
class Record:
    """One request, without its text."""

    route: str
    at: float
    query_length: int = 0
    stages_ms: dict[str, float] = field(default_factory=dict)
    #: "model", "facts" or None (no answer asked, or none written).
    answer_source: str | None = None
    answer_status: str = "not-asked"
    #: A model was configured and asked to write the answer.
    model_asked: bool = False
    provider: str | None = None
    model: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    #: None when the model has no published price (never guessed).
    cost_usd: float | None = 0.0
    error: str | None = None
    #: The answer model's tokens came from a usage hook (so the shown answer's are not added again).
    usage_noted: bool = False
    #: Agent mode: each tool call as (tool name, latency in ms, found something).
    tools: list[tuple[str, float, bool]] = field(default_factory=list)
    #: Agent mode: which planner ran, a refusal reason and the limit that stopped it, if any.
    planner: str | None = None
    refused: str | None = None
    stopped_by: str | None = None

    @property
    def fallback(self) -> bool:
        return self.model_asked and self.answer_status not in NOT_FALLBACK

    @property
    def grounded(self) -> bool | None:
        """True: the model's answer passed the check; False: it failed it; None: not checked."""
        if self.answer_status == "ungrounded":
            return False
        if self.answer_source == "model" and self.answer_status == "ok":
            return True
        return None


def percentile(values: list[float], p: float) -> float | None:
    """Nearest-rank percentile (p in 0..100); None for no values."""
    if not values:
        return None
    ordered = sorted(values)
    rank = max(1, math.ceil(p / 100 * len(ordered)))
    return round(ordered[rank - 1], 2)


def _rate(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


class MetricsRecorder:
    """Thread-safe: FastAPI runs sync routes and streams in a thread pool."""

    def __init__(self, capacity: int = DEFAULT_CAPACITY, clock: Callable[[], float] = time.time) -> None:
        if capacity < 1:
            raise ValueError("capacity must be at least 1")
        self.capacity = capacity
        self.clock = clock
        self._records: deque[Record] = deque(maxlen=capacity)
        self._lock = threading.Lock()
        self._total = 0
        self.started = clock()

    def record(self, rec: Record) -> None:
        with self._lock:
            self._records.append(rec)
            self._total += 1

    def start(self, route: str, query_length: int) -> Record:
        """A record to fill in as the request runs; `record()` it when done."""
        return Record(route=route, at=self.clock(), query_length=query_length)

    def records(self) -> list[Record]:
        with self._lock:
            return list(self._records)

    def summary(self) -> dict:
        with self._lock:
            records = list(self._records)
            total_seen = self._total
        n = len(records)
        routes = Counter(r.route for r in records)
        answered = [r for r in records if r.answer_source is not None]
        asked = [r for r in records if r.model_asked]
        fallbacks = [r for r in asked if r.fallback]
        checked = [r for r in records if r.grounded is not None]
        errors = [r for r in records if r.error]
        latency = {}
        for stage in STAGES:
            values = [r.stages_ms[stage] for r in records if stage in r.stages_ms]
            latency[stage] = {
                "count": len(values),
                "p50": percentile(values, 50),
                "p95": percentile(values, 95),
            }
        priced = [r for r in records if r.cost_usd is not None]
        tin = sum(r.input_tokens for r in records)
        tout = sum(r.output_tokens for r in records)
        cost = round(sum(r.cost_usd or 0.0 for r in priced), 8)
        models = Counter((r.provider, r.model) for r in asked if r.provider)
        calls = [t for r in records for t in r.tools]
        by_tool = {}
        for name in sorted({t[0] for t in calls}):
            mine = [t for t in calls if t[0] == name]
            values = [t[1] for t in mine]
            by_tool[name] = {
                "count": len(mine),
                "errors": sum(1 for t in mine if not t[2]),
                "p50": percentile(values, 50),
                "p95": percentile(values, 95),
            }
        agent = [r for r in records if r.route == "agent"]
        return {
            "window": {
                "capacity": self.capacity,
                "size": n,
                "total_seen": total_seen,
                "oldest_age_s": round(self.clock() - records[0].at, 1) if records else None,
            },
            "requests": {"total": n, "by_route": dict(sorted(routes.items()))},
            "answers": {
                "total": len(answered),
                "by_source": dict(sorted(Counter(r.answer_source for r in answered).items())),
                "by_status": dict(sorted(Counter(r.answer_status for r in answered).items())),
                "model_asked": len(asked),
                "fallbacks": len(fallbacks),
                "fallback_rate": _rate(len(fallbacks), len(asked)),
                "grounded_rate": _rate(sum(1 for r in checked if r.grounded), len(checked)),
            },
            "errors": {
                "count": len(errors),
                "rate": _rate(len(errors), n),
                "by_kind": dict(sorted(Counter(r.error for r in errors).items())),
            },
            "latency_ms": latency,
            "tokens": {
                "input": tin,
                "output": tout,
                "per_request": round((tin + tout) / n, 2) if n else None,
            },
            "cost_usd": {
                "total": cost,
                "per_request": round(cost / len(priced), 8) if priced else None,
                "unpriced_requests": n - len(priced),
            },
            "models": [
                {"provider": p, "model": m, "calls": c}
                for (p, m), c in sorted(models.items(), key=lambda kv: (-kv[1], kv[0]))
            ],
            "tools": {
                "calls": len(calls),
                "errors": sum(1 for t in calls if not t[2]),
                "per_request": round(len(calls) / len(agent), 2) if agent else None,
                "by_tool": by_tool,
            },
            "agent": {
                "requests": len(agent),
                "refused": sum(1 for r in agent if r.refused),
                "by_planner": dict(sorted(Counter(r.planner for r in agent if r.planner).items())),
                "stopped_by": dict(sorted(Counter(r.stopped_by for r in agent if r.stopped_by).items())),
            },
        }


def note_answer(rec: Record, answer, status: str, model, llm=None) -> None:
    """Fills a record from an answer (SearchAnswerText or DescribeAnswer or None) and its status.

    `model` is the configured Answerer (None: facts only). `llm` is the
    search's own model call (the reranker), whose tokens and cost count too.
    """
    rec.answer_status = status
    rec.model_asked = model is not None and status not in ("no-matches", "not-asked", "off")
    if answer is not None:
        rec.answer_source = getattr(answer, "source", "model")
    if model is not None and rec.model_asked:
        rec.provider, rec.model = model.provider, model.model
    if answer is not None and getattr(answer, "source", "model") == "model" and not rec.usage_noted:
        note_usage(rec, answer.provider, answer.model, answer.input_tokens, answer.output_tokens)
    if status in PROVIDER_ERRORS:
        rec.error = f"model_{status}"
    if llm is not None:
        note_llm(rec, llm)


def note_usage(rec: Record, provider: str, model: str, input_tokens: int, output_tokens: int) -> None:
    """One answer-model call's tokens and cost, whether or not its answer was shown."""
    rec.usage_noted = True
    rec.input_tokens += input_tokens
    rec.output_tokens += output_tokens
    rec.cost_usd = _add(rec.cost_usd, call_cost(provider, model, input_tokens, output_tokens))
    rec.provider, rec.model = provider, model


def usage_hook(rec: Record):
    """An `on_usage` callback for GroundedAnswering that notes into `rec`."""
    return lambda provider, model, tin, tout: note_usage(rec, provider, model, tin, tout)


def note_llm(rec: Record, llm) -> None:
    """The search's own model call (a reranker), from SearchResult.llm."""
    rec.input_tokens += llm.input_tokens
    rec.output_tokens += llm.output_tokens
    rec.cost_usd = _add(rec.cost_usd, llm.cost_usd)
    if rec.provider is None:
        rec.provider, rec.model = llm.provider, llm.model


def _add(a: float | None, b: float | None) -> float | None:
    if a is None or b is None:
        return None
    return round(a + b, 8)
