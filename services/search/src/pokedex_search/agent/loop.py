"""The agent loop: guard, plan, bounded tool calls, a grounded final answer, as a stream of events.

Events, in order (the same SSE framing as /search/stream):

  plan         {question, planner, intent, confidence, steps, limits, trace_id}
  tool_call    {id, step, tool, args}
  tool_result  {id, step, tool, ok, data, error, facts, latency_ms}
  delta        {text}                       the draft answer
  final        {answer, answer_status, planner, fallback, stopped_by, refusal, steps, usage, trace_id}

Bounds: at most `max_steps` tool calls per planner, `max_time_ms` of wall
time and `max_tokens` model tokens. Hitting one stops the loop and the
answer is written from the results so far. The time limit holds inside a
model turn too: each turn gets the time left as its provider timeout. The final answer always passes
the grounding check (answer.grounded_in_facts): every creature it names is
in a tool result (or the question) and every number is in a cited tool
result. A model answer that fails it is replaced by the facts answer,
written from the rules planner's tool results.
"""

from __future__ import annotations

import json
import re
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

from opentelemetry import trace
from opentelemetry.context import Context
from opentelemetry.trace import Span

from ..answer import STATS, SearchAnswerText, UsageHook, facts_answer, grounded_in_facts, question_terms
from ..corpus import Creature
from ..gateway.openai_compat import ProviderError
from ..gateway.telemetry import FALLBACK, failed_model_call, finish_model_call, start_model_call
from ..query import ParsedQuery, parse
from ..search import Searcher
from .guard import Guard
from .planner import LOOK_IT_UP, ModelPlanner, PlannedStep, RulesPlanner, tool_message
from .tools import Toolbox, ToolError, ToolResult

tracer = trace.get_tracer("pokedex_search.agent")

AGENT_NAME = "pokedex-agent"
#: Wrong tool calls (unknown tool, bad arguments) the model may correct before the rules take over.
MAX_INVALID_CALLS = 1
#: A timed-out turn this close to the end of the run's time was cut by the run's own limit.
_CUT_SLACK_S = 0.05
_WORD = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
_NUMBER = re.compile(r"\d+")

Event = tuple[str, dict]


@dataclass(frozen=True)
class AgentLimits:
    max_steps: int = 6
    max_time_ms: int = 20_000
    max_tokens: int = 4_000

    def as_dict(self) -> dict[str, int]:
        return {"max_steps": self.max_steps, "max_time_ms": self.max_time_ms, "max_tokens": self.max_tokens}


@dataclass
class _Run:
    question: str
    started: float
    context: Context
    results: list[ToolResult] = field(default_factory=list)
    steps: int = 0
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    stopped_by: str | None = None


def _join(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


class Agent:
    def __init__(
        self,
        catalogue: list[Creature],
        searcher: Searcher,
        guard: Guard | None = None,
        model: ModelPlanner | None = None,
        limits: AgentLimits | None = None,
        clock: Callable[[], float] = time.perf_counter,
    ) -> None:
        self.catalogue = catalogue
        self.by_name = {c.name: c for c in catalogue}
        self.names = set(self.by_name)
        self.toolbox = Toolbox(catalogue, searcher)
        self.guard = guard or Guard(catalogue)
        self.rules = RulesPlanner(catalogue)
        self.model = model
        self.limits = limits or AgentLimits()
        self.clock = clock

    # --- budget ---------------------------------------------------------------------------------

    def _over(self, run: _Run, tokens: bool = True) -> str | None:
        """The limit the run has reached, if any; the rules spend no tokens, so they skip that one."""
        if (self.clock() - run.started) * 1000 >= self.limits.max_time_ms:
            return "max_time"
        if tokens and run.input_tokens + run.output_tokens >= self.limits.max_tokens:
            return "max_tokens"
        if run.steps >= self.limits.max_steps:
            return "max_steps"
        return None

    def _time_left_s(self, run: _Run) -> float:
        return max(0.0, self.limits.max_time_ms / 1000 - (self.clock() - run.started))

    # --- tools ----------------------------------------------------------------------------------

    def _call(self, run: _Run, call_id: str, tool: str, args: Any) -> Iterator[Event]:
        """Runs one call as an `execute_tool` span; raises ToolError for a call that does not fit."""
        run.steps += 1
        run.calls += 1
        step = run.calls
        span = tracer.start_span(f"execute_tool {tool}", context=run.context)
        span.set_attribute("gen_ai.operation.name", "execute_tool")
        span.set_attribute("gen_ai.tool.name", tool)
        span.set_attribute("gen_ai.tool.call.id", call_id)
        span.set_attribute("gen_ai.tool.type", "function")
        start = time.perf_counter()
        try:
            yield "tool_call", {"id": call_id, "step": step, "tool": tool, "args": args}
            try:
                result = self.toolbox.run(tool, args if isinstance(args, dict) else {"_": args})
            except ToolError as e:
                span.set_attribute("error.type", "invalid_tool_call")
                span.set_attribute("pokedex.tool.latency_ms", round((time.perf_counter() - start) * 1000, 3))
                yield (
                    "tool_result",
                    {
                        "id": call_id,
                        "step": step,
                        "tool": tool,
                        "ok": False,
                        "data": {},
                        "error": str(e),
                        "facts": {},
                        "latency_ms": round((time.perf_counter() - start) * 1000, 3),
                    },
                )
                raise
            span.set_attribute("pokedex.tool.latency_ms", result.latency_ms)
            span.set_attribute("pokedex.tool.ok", result.ok)
            if not result.ok:
                span.set_attribute("error.type", "no_result")
            run.results.append(result)
            yield "tool_result", {"id": call_id, "step": step, **result.model_dump(mode="json")}
        finally:
            span.end()

    def _rules_loop(self, run: _Run, steps: list[PlannedStep]) -> Iterator[Event]:
        mine: list[ToolResult] = []
        run.steps = 0
        for planned in steps:
            stop = self._over(run, tokens=False)
            if stop:
                run.stopped_by = stop
                return
            args = planned.args if planned.derive is None else planned.derive(mine)
            if args is None:
                continue
            before = len(run.results)
            yield from self._call(run, f"rules_{run.calls + 1}", planned.tool, args)
            mine.extend(run.results[before:])

    # --- answers --------------------------------------------------------------------------------

    def compose(self, results: list[ToolResult]) -> str:
        """The facts answer: one sentence per useful tool result, only from what the tools returned."""
        out: list[str] = []
        for r in results:
            if not r.ok:
                continue
            if r.tool == "search":
                flt = {k: v for k, v in r.data["filter"].items() if k in ParsedQuery.model_fields}
                top = [self.by_name[n] for n in r.facts if n in self.by_name]
                text, _ = facts_answer(ParsedQuery.model_validate(flt), top)
                out.append(text)
            elif r.tool == "get_creature":
                c = self.by_name[r.data["name"]]
                text, _ = facts_answer(ParsedQuery(names=[c.name]), [c])
                out.append(text[:-1] + f"; weight {c.weight}, height {c.height}.")
            elif r.tool == "compare":
                names, stats, higher = r.data["names"], r.data["stats"], r.data["higher"]
                rows = [f"{s} {'/'.join(str(stats[s][n]) for n in names)}" for s in (*STATS, "weight")]
                text = f"{_join(names)} side by side: " + ", ".join(rows) + "."
                ahead = []
                for n in names:
                    won = [s for s in (*STATS, "weight") if higher[s] == n]
                    if won:
                        ahead.append(f"{n} on {', '.join(won)}")
                if ahead:
                    text += " Ahead: " + "; ".join(ahead) + "."
                out.append(text)
            elif r.tool == "evolution":
                d = r.data
                name = d["name"]
                bits = []
                if d["evolves_from"]:
                    bits.append(f"{name} evolves from {d['evolves_from']}")
                if d["evolves_into"]:
                    bits.append(f"{name} evolves into {_join(d['evolves_into'])}")
                text = (" and ".join(bits) if bits else f"{name} does not evolve in this catalogue") + "."
                for n, item in d["items"].items():
                    text += f" {n} needs the item {item}."
                if len(d["chain"]) > 2:
                    linear = all(len(self.by_name[n].evolves_to) <= 1 for n in d["chain"])
                    family = " → ".join(d["chain"]) if linear else _join(d["chain"])
                    text += (" The whole line: " if linear else " The whole family: ") + family + "."
                out.append(text)
        return " ".join(out)

    def _mentioned(self, text: str) -> list[str]:
        seen = [w for w in _WORD.findall(text.lower()) if w in self.names]
        return list(dict.fromkeys(seen))

    def _check(self, run: _Run, text: str) -> tuple[list[str], bool]:
        facts_by_name: dict[str, str] = {}
        for r in run.results:
            facts_by_name.update(r.facts)
        mentioned = self._mentioned(text)
        cited = [n for n in mentioned if n in facts_by_name]
        names, numbers = question_terms(parse(run.question, self.catalogue))
        numbers = numbers | set(_NUMBER.findall(run.question))
        ok = grounded_in_facts(text, cited, facts_by_name, set(mentioned), names, numbers)
        return cited, ok

    def _facts(self, run: _Run) -> SearchAnswerText | None:
        text = self.compose(run.results)
        if not text:
            return None
        cited, ok = self._check(run, text)
        # Built from the tool results only, so it passes; a failure here is a bug, not a fallback.
        if not ok:
            return None
        return SearchAnswerText(text=text, cited=cited, source="facts")

    # --- model ----------------------------------------------------------------------------------

    def _model_loop(self, run: _Run, on_usage: UsageHook | None) -> Iterator[Event]:
        """Tool calls by the model. Returns (status, text): status "ok" with its text, or why not."""
        assert self.model is not None
        messages = self.model.start(run.question)
        run.steps = 0
        invalid, nudged = 0, False
        while True:
            stop = self._over(run)
            if stop:
                run.stopped_by = stop
                return stop, None
            span = tracer.start_span(f"chat {self.model.model}", context=run.context)
            start_model_call(span, self.model.provider, self.model.model)
            try:
                turn = self.model.turn(messages, timeout_s=self._time_left_s(run))
            except ProviderError as e:
                failed_model_call(span, e.kind)
                span.end()
                if e.kind == "timeout" and self._time_left_s(run) < _CUT_SLACK_S:
                    # The turn was cut at the run's own limit, not the provider's.
                    run.stopped_by = "max_time"
                    return "max_time", None
                return e.kind, None
            finish_model_call(
                span,
                provider=self.model.provider,
                response_model=self.model.model,
                input_tokens=turn.input_tokens,
                output_tokens=turn.output_tokens,
                latency_ms=turn.latency_ms,
            )
            span.set_attribute("pokedex.agent.tool_calls", len(turn.calls))
            span.end()
            run.input_tokens += turn.input_tokens
            run.output_tokens += turn.output_tokens
            if on_usage is not None:
                on_usage(self.model.provider, self.model.model, turn.input_tokens, turn.output_tokens)
            messages.append(turn.message)
            if not turn.calls:
                if not run.results and not nudged:
                    # An answer before any tool result cannot be grounded: ask once to look it up.
                    nudged = True
                    messages.append({"role": "user", "content": LOOK_IT_UP})
                    continue
                return ("ok", turn.text) if turn.text else ("no_answer", None)
            for call_id, tool, args in turn.calls:
                if run.steps >= self.limits.max_steps:
                    run.stopped_by = "max_steps"
                    return "max_steps", None
                before = len(run.results)
                try:
                    yield from self._call(run, call_id, tool, args)
                except ToolError as e:
                    # One wrong call is told why and may be corrected; the next one hands over.
                    invalid += 1
                    if invalid > MAX_INVALID_CALLS:
                        return "invalid_tool_call", None
                    messages.append(
                        {"role": "tool", "tool_call_id": call_id, "content": json.dumps({"error": str(e)})}
                    )
                    continue
                messages.append(tool_message(call_id, run.results[before]))

    # --- the run ----------------------------------------------------------------------------------

    def run(
        self, question: str, context: Context | None = None, on_usage: UsageHook | None = None
    ) -> Iterator[Event]:
        root = tracer.start_span(f"invoke_agent {AGENT_NAME}", context=context)
        root.set_attribute("gen_ai.operation.name", "invoke_agent")
        root.set_attribute("gen_ai.agent.name", AGENT_NAME)
        root.set_attribute("pokedex.agent.question_length", len(question))
        run = _Run(question=question, started=self.clock(), context=trace.set_span_in_context(root))
        trace_id = format(root.get_span_context().trace_id, "032x")
        status = "stopped"
        try:
            for event in self._events(run, root, trace_id, on_usage):
                if event[0] == "final":
                    status = event[1]["answer_status"]
                yield event
        except GeneratorExit:
            root.set_attribute("pokedex.agent.status", "stopped")
            raise
        finally:
            root.set_attribute("pokedex.agent.status", status)
            root.set_attribute("pokedex.agent.tool_calls", run.calls)
            if run.stopped_by:
                root.set_attribute("pokedex.agent.stopped_by", run.stopped_by)
            root.end()

    def _events(self, run: _Run, root: Span, trace_id: str, on_usage: UsageHook | None) -> Iterator[Event]:
        verdict = self.guard.check(run.question)
        planner = "model" if self.model is not None and verdict.allowed else "rules"
        root.set_attribute("pokedex.agent.planner", planner)
        steps = self.rules.plan(run.question, verdict.intent) if verdict.allowed else []
        yield (
            "plan",
            {
                "question": run.question,
                "planner": planner,
                "model": f"{self.model.provider}:{self.model.model}" if planner == "model" else None,
                "intent": verdict.intent,
                "confidence": verdict.confidence,
                # The rules' plan; a model plans one round at a time, so its steps arrive as tool calls.
                "steps": [s.describe() for s in steps] if planner == "rules" else [],
                "limits": self.limits.as_dict(),
                "trace_id": trace_id,
            },
        )

        def final(answer: SearchAnswerText | None, status: str, fallback: str | None = None, refusal=None):
            if planner == "model":
                # A model was asked to plan: did its answer reach the person, or did the rules take over?
                root.set_attribute(FALLBACK, fallback is not None)
            return "final", {
                "answer": answer.model_dump(mode="json") if answer else None,
                "answer_status": status,
                "planner": planner,
                "fallback": fallback,
                "stopped_by": run.stopped_by,
                "refusal": refusal,
                "steps": run.calls,
                "usage": {"input_tokens": run.input_tokens, "output_tokens": run.output_tokens},
                "trace_id": trace_id,
            }

        if not verdict.allowed:
            root.set_attribute("pokedex.agent.refused", verdict.reason or "")
            yield final(None, "refused", refusal={"reason": verdict.reason, "message": verdict.message})
            return

        if self.model is not None:
            status, text = yield from self._model_loop(run, on_usage)
            if status == "ok" and text:
                yield "delta", {"text": text}
                cited, ok = self._check(run, text)
                if ok:
                    answer = SearchAnswerText(
                        text=text,
                        cited=cited,
                        source="model",
                        provider=self.model.provider,
                        model=self.model.model,
                        input_tokens=run.input_tokens,
                        output_tokens=run.output_tokens,
                        latency_ms=round((self.clock() - run.started) * 1000, 2),
                    )
                    yield final(answer, "ok")
                    return
                status = "ungrounded"
            # The facts fallback: the rules' plan, unless the time is up.
            if run.stopped_by != "max_time":
                run.results = []
                yield from self._rules_loop(run, steps)
            answer = self._facts(run)
            if answer is not None:
                yield "delta", {"text": answer.text}
            yield final(answer, status, fallback="rules")
            return

        yield from self._rules_loop(run, steps)
        answer = self._facts(run)
        if answer is None:
            yield final(None, run.stopped_by or "no-matches")
            return
        yield "delta", {"text": answer.text}
        yield final(answer, "ok")
