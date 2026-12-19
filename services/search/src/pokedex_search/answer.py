"""Grounded answers for search: retrieval-augmented generation over the catalogue.

The search hits are the only context. Each hit becomes a line of facts (types,
stats, abilities, evolution, moves) taken from the catalogue. Two writers:

* `facts`: a deterministic sentence built from those facts. Always available,
  no model, used by evals and as the fallback.
* `model`: a local model (SEARCH_ANSWER_LLM, e.g. `ollama:qwen3:1.7b`) given
  the same facts, constrained to JSON whose citations are an enum of the hit
  names. Its answer is checked before anyone sees it: citations must be hits,
  any catalogue name in the text must be cited (or named in the question), and
  every number in the text must appear in the cited facts. A failed check
  falls back to the facts answer and says why in `answer_status`.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

from opentelemetry import trace
from pydantic import BaseModel

from .corpus import Creature
from .describe import Answerer, DescribeHit
from .gateway.openai_compat import ProviderError
from .query import ParsedQuery
from .search import SearchResult

tracer = trace.get_tracer("pokedex_search.answer")

STATS = ("hp", "attack", "defense", "special-attack", "special-defense", "speed")

SYSTEM = (
    "You answer questions about creatures in a catalogue. Use only the facts given. "
    "Answer in one or two short sentences, name the best match first, use numbers only "
    "as they appear in the facts, and cite every creature you mention. "
    "If the facts do not answer the question, say so."
)


class SearchAnswerText(BaseModel):
    text: str
    cited: list[str]
    #: "facts" (built from the catalogue) or "model" (written by the local model and checked).
    source: Literal["facts", "model"]
    provider: str | None = None
    model: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0


def _value(c: Creature, stat: str) -> int:
    return c.stats[stat] if stat in c.stats else int(getattr(c, stat))


def facts(c: Creature) -> str:
    """One line of catalogue facts: what the model may say about this creature."""
    parts = [
        f"{c.name}: {' and '.join(c.types)} type",
        ", ".join(f"{s} {c.stats[s]}" for s in STATS),
        f"height {c.height}, weight {c.weight}",
        "abilities " + ", ".join(c.abilities),
    ]
    if c.evolves_from:
        parts.append(f"evolves from {c.evolves_from}")
    if c.evolves_to:
        parts.append("evolves into " + ", ".join(c.evolves_to))
    if c.evolution_item:
        parts.append(f"evolves with item {c.evolution_item}")
    parts.append("moves " + ", ".join(m.name for m in c.moves))
    return "; ".join(parts) + "."


def _join(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def _scope(p: ParsedQuery) -> str:
    bits = []
    if p.types:
        bits.append(" and ".join(p.types) + " types")
    for stat, value in p.min_stats.items():
        bits.append(f"{stat} at least {value}")
    if p.move:
        bits.append(f"that know {p.move}")
    if p.ability:
        bits.append(f"with {p.ability}")
    return " among " + ", ".join(bits) if bits else ""


def facts_answer(p: ParsedQuery, top: list[Creature]) -> tuple[str, list[str]]:
    """A one-sentence answer built only from the top hits' catalogue facts."""
    if not top:
        return "", []
    if p.sort_by:
        s, lead = p.sort_by, top[:3]
        text = f"{lead[0].name} has the highest {s}{_scope(p)} ({_value(lead[0], s)})"
        if len(lead) > 1:
            text += ", then " + _join([f"{c.name} ({_value(c, s)})" for c in lead[1:]])
        return text + ".", [c.name for c in lead]
    if p.evolves_from:
        names = [c.name for c in top[:3]]
        return f"{p.evolves_from} evolves into {_join(names)}.", names
    if p.evolves_into:
        names = [c.name for c in top[:3]]
        verb = "evolves" if len(names) == 1 else "evolve"
        return f"{_join(names)} {verb} into {p.evolves_into}.", names
    if p.names and top[0].name in p.names:
        c = top[0]
        best = max(STATS, key=lambda s: c.stats[s])
        return (
            f"{c.name} is a {' and '.join(c.types)} type whose best stat is {best} "
            f"({c.stats[best]}); abilities: {', '.join(c.abilities)}.",
            [c.name],
        )
    lead = top[:3]
    label = f"Creatures{_scope(p)}" if p.structured() else "Best matches"

    def detail(c: Creature) -> str:
        shown = ["/".join(c.types)] + [f"{s} {_value(c, s)}" for s in p.min_stats]
        return f"{c.name} ({', '.join(shown)})"

    return f"{label}: " + "; ".join(detail(c) for c in lead) + ".", [c.name for c in lead]


_WORD = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
_NUMBER = re.compile(r"\d+")


def question_terms(p: ParsedQuery) -> tuple[set[str], set[str]]:
    """Creature names and numbers the question itself gave; an answer may repeat them."""
    names = set(p.names) | {n for n in (p.evolves_from, p.evolves_into) if n}
    return names, {str(v) for v in p.min_stats.values()}


def grounded(
    text: str,
    cited: list[str],
    context: list[Creature],
    catalogue: set[str],
    question_names: set[str],
    question_numbers: set[str] = frozenset(),
) -> bool:
    """Citations are hits; named creatures are cited or asked about.

    Every number must be in the cited facts or in the question's filter.
    """
    by_name = {c.name: c for c in context}
    if not cited or any(n not in by_name for n in cited):
        return False
    mentioned = {w for w in _WORD.findall(text.lower()) if w in catalogue and len(w) > 3}
    if not mentioned <= set(cited) | question_names:
        return False
    allowed = set(question_numbers)
    for n in cited:
        allowed |= set(_NUMBER.findall(facts(by_name[n])))
    return set(_NUMBER.findall(text)) <= allowed


@dataclass
class SearchAnswerer:
    catalogue: list[Creature]
    #: The local model; None means facts answers only.
    model: Answerer | None = None
    #: How many hits the answer may use.
    context: int = 5

    def __post_init__(self) -> None:
        self.by_name = {c.name: c for c in self.catalogue}
        self.names = set(self.by_name)

    def answer(self, question: str, result: SearchResult) -> tuple[SearchAnswerText | None, str]:
        """The answer and its status: ok, no-matches, or why the model answer was not used."""
        top = [self.by_name[h.name] for h in result.hits[: self.context] if h.name in self.by_name]
        if not top:
            return None, "no-matches"
        p = result.parsed
        text, cited = facts_answer(p, top)
        fallback = SearchAnswerText(text=text, cited=cited, source="facts")
        if self.model is None:
            return fallback, "ok"
        question_names, question_numbers = question_terms(p)
        with tracer.start_as_current_span("search.answer") as span:
            span.set_attribute("gen_ai.operation.name", "chat")
            span.set_attribute("gen_ai.provider.name", self.model.provider)
            span.set_attribute("gen_ai.request.model", self.model.model)
            hits = [DescribeHit(id=c.id, name=c.name, score=0.0, description=facts(c)) for c in top]
            try:
                text, cited, tin, tout, ms = self.model.answer(question, hits)
            except ProviderError as e:
                span.set_attribute("error.type", e.kind)
                return fallback, e.kind
            span.set_attribute("gen_ai.usage.input_tokens", tin)
            span.set_attribute("gen_ai.usage.output_tokens", tout)
            cited = list(dict.fromkeys(cited))
            if not grounded(text, cited, top, self.names, question_names, question_numbers):
                span.set_attribute("search.answer_status", "ungrounded")
                return fallback, "ungrounded"
            span.set_attribute("search.answer_status", "ok")
        return (
            SearchAnswerText(
                text=text,
                cited=cited,
                source="model",
                provider=self.model.provider,
                model=self.model.model,
                input_tokens=tin,
                output_tokens=tout,
                latency_ms=ms,
            ),
            "ok",
        )
