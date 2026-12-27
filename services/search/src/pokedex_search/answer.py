"""Grounded answers for search: retrieval-augmented generation over the catalogue.

The search hits are the only context. Each hit becomes a line of facts (types,
stats, abilities, evolution, moves) taken from the catalogue. Two writers:

* `facts`: a deterministic sentence built from those facts. Always available,
  no model, used by evals and as the fallback.
* `model`: a local model (SEARCH_ANSWER_LLM, e.g. `ollama:qwen3:1.7b`) given
  the same facts, constrained to JSON whose citations are an enum of the hit
  names. Its final answer is checked: citations must be hits,
  any catalogue name in the text must be cited (or named in the question), and
  explicit stat values must match the creature they describe. A failed check
  falls back to the facts answer and says why in `answer_status`.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from typing import Literal

from opentelemetry import trace
from opentelemetry.context import Context
from pydantic import BaseModel

from .corpus import Creature
from .describe import Answerer, DescribeHit, StreamedAnswer
from .gateway.openai_compat import ProviderError
from .gateway.telemetry import failed_model_call, fell_back, finish_model_call, start_model_call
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


# Match both "speed of 95" and "95 speed". Keep special stats distinct from
# attack and defense. The agent also writes ordered comparisons like "hp 80/65".
_STAT = r"hp|(?:special[- ])?(?:attack|defense)|speed|height|weight"
_FACT_VALUE = re.compile(rf"(?<![-\w])({_STAT}) (\d+)\b")
_CLAIM = re.compile(
    rf"\b(?:(?P<label>{_STAT}|fastest)\s*(?:(?:is|of|:|=)\s*)?\(?(?P<values>\d+(?:/\d+)*)"
    rf"|(?P<value>\d+)\s+(?P<suffix>{_STAT}))\b",
)


def _stats_match(text: str, cited: list[str], facts_by_name: dict[str, str], names: set[str]) -> bool:
    """Check explicit stat claims against the subject, never the pooled citation numbers."""
    evidence = {n.lower(): set(_FACT_VALUE.findall(facts_by_name[n].lower())) for n in cited}
    text = text.lower()
    subjects: list[str] = []
    end = 0
    for claim in _CLAIM.finditer(text):
        subjects.extend(word for word in _WORD.findall(text[end : claim.start()]) if word in names)
        end = claim.end()
        stat = (claim["label"] or claim["suffix"]).replace(" ", "-")
        if stat == "fastest":
            stat = "speed"
        values = (claim["values"] or claim["value"]).split("/")
        # Comparisons follow mention order. A single claim refers to the last
        # named subject, or the sole citation when the subject is implicit.
        owners = list(dict.fromkeys(subjects)) if len(values) > 1 else subjects[-1:] or list(evidence)
        if len(owners) != len(values):
            return False
        for owner, value in zip(owners, values, strict=True):
            if (stat, value) not in evidence.get(owner, set()):
                return False
    return True


def question_terms(p: ParsedQuery) -> tuple[set[str], set[str]]:
    """Creature names and numbers the question itself gave; an answer may repeat them."""
    names = set(p.names) | {n for n in (p.evolves_from, p.evolves_into) if n}
    return names, {str(v) for v in p.min_stats.values()}


def grounded_in_facts(
    text: str,
    cited: list[str],
    facts_by_name: dict[str, str],
    mentioned: set[str],
    question_names: set[str],
    question_numbers: set[str] = frozenset(),
    *,
    creature_stats: bool = True,
) -> bool:
    """The grounding check for any catalogue, given each hit's line of facts.

    Citations must be hits (keys of facts_by_name), every catalogue name the
    text mentions must be cited or asked about, and every number in the text
    must be in the cited facts or in the question. Explicit creature stats
    must also match the cited subject and field.
    """
    if not cited or any(n not in facts_by_name for n in cited):
        return False
    if not mentioned <= set(cited) | question_names:
        return False
    allowed = set(question_numbers)
    for n in cited:
        allowed |= set(_NUMBER.findall(facts_by_name[n]))
    if not set(_NUMBER.findall(text)) <= allowed:
        return False
    names = {name.lower() for name in mentioned | set(cited)}
    return not creature_stats or _stats_match(text, cited, facts_by_name, names)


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
    mentioned = {w for w in _WORD.findall(text.lower()) if w in catalogue and len(w) > 3}
    return grounded_in_facts(
        text, cited, {c.name: facts(c) for c in context}, mentioned, question_names, question_numbers
    )


#: Told of every model call that returned, grounded or not: (provider, model, input, output tokens).
UsageHook = Callable[[str, str, int, int], None]


class GroundedAnswering:
    """Facts answer, optional model answer, grounding check and streaming, for any catalogue.

    A subclass says what the context is: `_prepare` (the top hits and the
    facts answer), `_hits` (the lines the model reads) and `_checked` (the
    grounding check). It has the attributes `model` (an Answerer or None).
    """

    model: Answerer | None

    def _prepare(self, result) -> tuple[list | None, SearchAnswerText | None]:
        raise NotImplementedError

    def _checked(self, result, top: list, text: str, cited: list[str]) -> tuple[list[str], bool]:
        raise NotImplementedError

    def _hits(self, top: list) -> list[DescribeHit]:
        raise NotImplementedError

    def answer(
        self, question: str, result, on_usage: UsageHook | None = None
    ) -> tuple[SearchAnswerText | None, str]:
        """The answer and its status: ok, no-matches, or why the model answer was not used.

        `on_usage` hears the tokens of a model call even when its answer is
        then replaced by the facts, so an ungrounded answer's cost is still counted.
        """
        top, fallback = self._prepare(result)
        if top is None:
            return None, "no-matches"
        if self.model is None:
            return fallback, "ok"
        with tracer.start_as_current_span("search.answer") as span:
            start_model_call(span, self.model.provider, self.model.model)
            try:
                text, cited, tin, tout, ms = self.model.answer(question, self._hits(top))
            except ProviderError as e:
                failed_model_call(span, e.kind)
                return fallback, e.kind
            finish_model_call(
                span,
                provider=self.model.provider,
                response_model=self.model.model,
                input_tokens=tin,
                output_tokens=tout,
                latency_ms=ms,
            )
            if on_usage is not None:
                on_usage(self.model.provider, self.model.model, tin, tout)
            cited, ok = self._checked(result, top, text, cited)
            if not ok:
                fell_back(span)
                span.set_attribute("search.answer_status", "ungrounded")
                return fallback, "ungrounded"
            span.set_attribute("search.answer_status", "ok")
        return self._model_text(text, cited, tin, tout, ms), "ok"

    def _model_text(self, text: str, cited: list[str], tin: int, tout: int, ms: float) -> SearchAnswerText:
        assert self.model is not None
        return SearchAnswerText(
            text=text,
            cited=cited,
            source="model",
            provider=self.model.provider,
            model=self.model.model,
            input_tokens=tin,
            output_tokens=tout,
            latency_ms=ms,
        )

    def stream(
        self, question: str, result, context: Context | None = None, on_usage: UsageHook | None = None
    ) -> Iterator[tuple[str, dict]]:
        """("delta", {"text"}) as the model writes, then one ("final", {"answer", "answer_status"}).

        The deltas are a draft. The final answer is the checked one: the model's
        text when it is grounded in the hits, else the facts answer, which the
        page shows in place of the draft. Closing this iterator closes the
        request to the model.
        """

        def final(answer: SearchAnswerText | None, status: str) -> tuple[str, dict]:
            return "final", {
                "answer": answer.model_dump(mode="json") if answer else None,
                "answer_status": status,
            }

        top, fallback = self._prepare(result)
        if top is None:
            yield final(None, "no-matches")
            return
        if self.model is None:
            yield final(fallback, "ok")
            return
        span = tracer.start_span("search.answer", context=context)
        start_model_call(span, self.model.provider, self.model.model)
        span.set_attribute("pokedex.llm.streamed", True)
        try:
            done: StreamedAnswer | None = None
            try:
                for kind, value in self.model.stream(question, self._hits(top)):
                    if kind == "delta":
                        yield "delta", {"text": value}
                    else:
                        done = value  # type: ignore[assignment]
            except ProviderError as e:
                failed_model_call(span, e.kind)
                span.set_attribute("search.answer_status", e.kind)
                yield final(fallback, e.kind)
                return
            assert done is not None
            finish_model_call(
                span,
                provider=self.model.provider,
                response_model=self.model.model,
                input_tokens=done.input_tokens,
                output_tokens=done.output_tokens,
                latency_ms=done.latency_ms,
            )
            span.set_attribute("pokedex.llm.ttft_ms", done.ttft_ms)
            if on_usage is not None:
                on_usage(self.model.provider, self.model.model, done.input_tokens, done.output_tokens)
            cited, ok = self._checked(result, top, done.text, done.cited)
            if not ok:
                fell_back(span)
                span.set_attribute("search.answer_status", "ungrounded")
                yield final(fallback, "ungrounded")
                return
            span.set_attribute("search.answer_status", "ok")
            yield final(
                self._model_text(done.text, cited, done.input_tokens, done.output_tokens, done.latency_ms),
                "ok",
            )
        except GeneratorExit:
            span.set_attribute("search.answer_status", "stopped")
            raise
        finally:
            span.end()


@dataclass
class SearchAnswerer(GroundedAnswering):
    catalogue: list[Creature]
    #: The local model; None means facts answers only.
    model: Answerer | None = None
    #: How many hits the answer may use.
    context: int = 5

    def __post_init__(self) -> None:
        self.by_name = {c.name: c for c in self.catalogue}
        self.names = set(self.by_name)

    def _prepare(self, result: SearchResult):
        top = [self.by_name[h.name] for h in result.hits[: self.context] if h.name in self.by_name]
        if not top:
            return None, None
        text, cited = facts_answer(result.parsed, top)
        return top, SearchAnswerText(text=text, cited=cited, source="facts")

    def _checked(self, result: SearchResult, top: list[Creature], text: str, cited: list[str]):
        question_names, question_numbers = question_terms(result.parsed)
        cited = list(dict.fromkeys(cited))
        return cited, grounded(text, cited, top, self.names, question_names, question_numbers)

    def _hits(self, top: list[Creature]) -> list[DescribeHit]:
        return [DescribeHit(id=c.id, name=c.name, score=0.0, description=facts(c)) for c in top]
