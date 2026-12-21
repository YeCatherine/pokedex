"""Who picks the tool calls: the rules (always available) or a local model with tool calling.

RulesPlanner turns the question into a short plan with the search's own
parser (types, stats, superlatives, names, evolution phrases) and the
decision model's intent. A later step may use an earlier step's results
("the two fastest water types" -> search, then compare the two it found).

ModelPlanner asks an OpenAI-compatible model (Ollama, llama.cpp, vLLM) for
tool calls, one round at a time, and returns its final text. It does not
run tools itself: the loop validates and runs every call.
"""

from __future__ import annotations

import json
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from ..corpus import Creature
from ..gateway.openai_compat import OpenAICompatibleClient, ProviderError
from ..query import parse
from ..text import TYPES, words
from .tools import TOOL_NAMES, ToolResult, tool_schemas

NUMBERS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "both": 2, "pair": 2, "top": None}
COMPARE_WORDS = {"compare", "comparing", "vs", "versus", "difference", "differences", "against"}
EVOLUTION_WORDS = {"evolve", "evolves", "evolved", "evolution", "evolutions", "chain", "become", "becomes"}
FILTER_FIELDS = ("types", "sort_by", "min_stats", "move", "ability", "evolves_with_item")


@dataclass
class PlannedStep:
    tool: str
    why: str
    #: Fixed arguments, or None when they come from an earlier step's results.
    args: dict | None = None
    #: Builds the arguments from the results so far; None means "skip, nothing to work on".
    derive: Callable[[list[ToolResult]], dict | None] | None = None
    #: The index of the step whose results `derive` reads (for the plan event).
    uses: int | None = None

    def describe(self) -> dict:
        return {"tool": self.tool, "args": self.args, "uses": self.uses, "why": self.why}


def _count(question: str) -> int | None:
    for w in words(question):
        if w.isdigit() and 1 <= int(w) <= 10:
            return int(w)
        if NUMBERS.get(w):
            return NUMBERS[w]
    return None


def _names_of(results: list[ToolResult], index: int, limit: int) -> list[str]:
    if index >= len(results) or not results[index].ok:
        return []
    return [r["name"] for r in results[index].data.get("results", [])][:limit]


class RulesPlanner:
    name = "rules"

    def __init__(self, catalogue: list[Creature]) -> None:
        self.catalogue = catalogue

    def plan(self, question: str, intent: str = "describe") -> list[PlannedStep]:
        p = parse(question, self.catalogue)
        said = set(words(question))
        n = _count(question)
        wants_compare = bool(said & COMPARE_WORDS)
        wants_evolution = bool(said & EVOLUTION_WORDS) or intent == "evolution"
        target = p.evolves_from or p.evolves_into
        flt: dict[str, Any] = {k: getattr(p, k) for k in FILTER_FIELDS if getattr(p, k)}

        if len(p.names) >= 2:
            names = p.names[:4]
            return [PlannedStep("compare", f"Compare {', '.join(names)}", {"names": names})]
        if target and not flt:
            return [PlannedStep("evolution", f"Look up the evolution chain of {target}", {"name": target})]
        if p.names and wants_evolution and not flt:
            name = p.names[0]
            return [PlannedStep("evolution", f"Look up the evolution chain of {name}", {"name": name})]
        if p.names and wants_compare and flt:
            name = p.names[0]
            search = PlannedStep("search", "Find the best match for the filter", {**flt, "limit": 1})
            compare = PlannedStep(
                "compare",
                f"Compare {name} with it",
                derive=lambda rs: {"names": [name, *_names_of(rs, 0, 1)]} if _names_of(rs, 0, 1) else None,
                uses=0,
            )
            return [search, compare]
        if p.names:
            return [PlannedStep("get_creature", f"Look up {name}", {"name": name}) for name in p.names[:1]]
        if target:
            flt["evolves_from" if p.evolves_from else "evolves_into"] = target
        if not flt:
            text = p.text or question
            return [
                PlannedStep(
                    "search", "Search the catalogue by meaning", {"text": text[:200], "limit": n or 5}
                )
            ]
        if wants_compare:
            k = max(2, min(n or 2, 4))
            search = PlannedStep("search", f"Find the top {k} for the filter", {**flt, "limit": k})
            compare = PlannedStep(
                "compare",
                "Compare them stat by stat",
                derive=lambda rs: {"names": _names_of(rs, 0, k)} if len(_names_of(rs, 0, k)) >= 2 else None,
                uses=0,
            )
            return [search, compare]
        if wants_evolution and not target:
            search = PlannedStep("search", "Find the best match for the filter", {**flt, "limit": 1})
            evolution = PlannedStep(
                "evolution",
                "Look up what it evolves into",
                derive=lambda rs: {"name": _names_of(rs, 0, 1)[0]} if _names_of(rs, 0, 1) else None,
                uses=0,
            )
            return [search, evolution]
        limit = n or (3 if p.sort_by else 5)
        return [PlannedStep("search", "Search the catalogue with the filter", {**flt, "limit": limit})]


SYSTEM = (
    "You answer questions about a small catalogue of made-up creatures by calling tools. "
    "Never guess: look everything up. The types are " + ", ".join(TYPES) + " (fire is ember, "
    "ghost is shade, electric is spark, ice is crystal, grass is forest, rock and ground are earth, "
    "flying is air). Use search with a filter to find creatures (sort_by for 'fastest', 'heaviest'), "
    "get_creature for one creature, compare for two to four creatures by name, and evolution for "
    "what a creature evolves from or into. When the tool results answer the question, reply in one "
    "or two short sentences without calling a tool: name each creature you mention and use numbers "
    "only as the tools gave them."
)

_THINK = re.compile(r"<think>.*?</think>", re.DOTALL)
_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$")
_NAMED_ARGS = re.compile(r"^(" + "|".join(TOOL_NAMES) + r")\s*(\{.*\})$", re.DOTALL)

#: Said once when the model answers before looking anything up.
LOOK_IT_UP = "Look it up with the tools first; answer only from what they return."


def calls_in_text(text: str) -> list[tuple[str, str, Any]]:
    """A tool call written as text instead of a tool call (small models do this).

    Two shapes: {"name": "search", "arguments": {...}} and `search {...}`.
    Anything else is not a call.
    """
    raw = _FENCE.sub("", text.strip())
    try:
        data = json.loads(raw)
    except ValueError:
        data = None
    if isinstance(data, dict) and data.get("name") in TOOL_NAMES and isinstance(data.get("arguments"), dict):
        return [(f"text_{uuid4().hex[:8]}", data["name"], data["arguments"])]
    match = _NAMED_ARGS.match(raw)
    if match:
        try:
            args = json.loads(match.group(2))
        except ValueError:
            return []
        if isinstance(args, dict):
            return [(f"text_{uuid4().hex[:8]}", match.group(1), args)]
    return []


@dataclass
class ModelTurn:
    #: (call id, tool name, raw arguments) for each tool call, in order.
    calls: list[tuple[str, str, Any]]
    text: str
    input_tokens: int
    output_tokens: int
    latency_ms: float
    #: The assistant message as sent back to the model with the tool results.
    message: dict


@dataclass
class ModelPlanner:
    """Tool calling through any OpenAI-compatible server."""

    provider: str
    model: str
    client: OpenAICompatibleClient
    system: str = SYSTEM
    tools: list[dict] = field(default_factory=tool_schemas)
    name: str = "model"

    def start(self, question: str) -> list[dict]:
        return [{"role": "system", "content": self.system}, {"role": "user", "content": question}]

    def turn(self, messages: list[dict], timeout_s: float | None = None) -> ModelTurn:
        """One model round; `timeout_s` is the time the run has left, so a slow turn cannot outlive it."""
        body: dict[str, Any] = {
            "model": self.model,
            "temperature": 0,
            "messages": messages,
            "tools": self.tools,
        }
        if self.provider == "ollama":
            body["reasoning_effort"] = "none"
        before = (self.client.stats.input_tokens, self.client.stats.output_tokens)
        start = time.perf_counter()
        data = self.client.post("/chat/completions", body, timeout_s=timeout_s)
        latency = round((time.perf_counter() - start) * 1000, 2)
        try:
            message = data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError) as e:
            raise ProviderError("malformed", f"{self.provider}:{self.model}: no message") from e
        calls = []
        for i, call in enumerate(message.get("tool_calls") or []):
            fn = call.get("function") or {}
            raw = fn.get("arguments")
            if isinstance(raw, str):
                try:
                    raw = json.loads(raw) if raw.strip() else {}
                except ValueError:
                    raw = None
            calls.append((str(call.get("id") or f"call_{i}"), str(fn.get("name") or ""), raw))
        text = _THINK.sub("", str(message.get("content") or "")).strip()
        echoed = {"role": "assistant", "content": message.get("content") or ""}
        if message.get("tool_calls"):
            echoed["tool_calls"] = message["tool_calls"]
        elif found := calls_in_text(text):
            calls = found
            text = ""
            echoed = {
                "role": "assistant",
                "content": "",
                "tool_calls": [
                    {"id": i, "type": "function", "function": {"name": n, "arguments": json.dumps(a)}}
                    for i, n, a in calls
                ],
            }
        return ModelTurn(
            calls=calls,
            text=text,
            input_tokens=self.client.stats.input_tokens - before[0],
            output_tokens=self.client.stats.output_tokens - before[1],
            latency_ms=latency,
            message=echoed,
        )


def tool_message(call_id: str, result: ToolResult) -> dict:
    """A tool result as the model reads it: the data, or why it found nothing."""
    content = result.data if result.ok else {"error": result.error}
    return {"role": "tool", "tool_call_id": call_id, "content": json.dumps(content, separators=(",", ":"))}
