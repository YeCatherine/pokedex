"""Describe it, server tier: visual-index retrieval plus a short answer citing only retrieved species.

Retrieval is BM25 over each species' visual description fused (RRF) with the
configured embedder. The answer is optional (DESCRIBE_LLM, e.g.
`ollama:qwen3:1.7b`): the model gets the top descriptions only, must answer
with JSON whose citations are an enum of the retrieved names, and the answer
is checked again here: a citation outside the retrieved set, or any other
catalogue name in the text, rejects the answer (the hits are still returned).
"""

from __future__ import annotations

import json
import os
import re
import time
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from opentelemetry import trace
from pydantic import BaseModel

from .bm25 import BM25
from .embed import Embedder, HashingEmbedder, cosine
from .gateway.openai_compat import OpenAICompatibleClient, ProviderError
from .gateway.stream_json import JsonStringField
from .gateway.telemetry import failed_model_call, fell_back, finish_model_call, start_model_call
from .text import terms

DATA = Path(__file__).resolve().parents[2] / "data" / "visual-index.json"
RRF_K = 60
tracer = trace.get_tracer("pokedex_search.describe")

SYSTEM = (
    "You help people find a creature in a catalogue from what it looks like. "
    "Use only the descriptions given. Answer in one or two short sentences, name the best match "
    "first, and cite every creature you mention. If none fits, say so."
)


SHAPE_WORDS = {
    "ball": "round, ball-shaped body",
    "squiggle": "long, serpent-like body",
    "fish": "fish-like body with fins",
    "arms": "body with arms",
    "blob": "soft, shapeless body",
    "upright": "upright, two-legged body with a tail",
    "legs": "body with legs and no arms",
    "quadruped": "four-legged body",
    "wings": "winged, bird-like body",
    "tentacles": "body with tentacles",
    "heads": "body with several heads",
    "humanoid": "humanoid body",
    "bug-wings": "insect body with wings",
    "armor": "armoured body",
}

HABITAT_WORDS = {
    "cave": "caves",
    "forest": "forests",
    "grassland": "grasslands",
    "mountain": "mountains",
    "rare": "rarely seen places",
    "rough-terrain": "rough terrain",
    "sea": "the sea",
    "urban": "towns and cities",
    "waters-edge": "the water's edge",
}


@dataclass(frozen=True)
class VisualEntry:
    id: int
    name: str
    color: str
    shape: str
    habitat: str | None
    genus: str
    text: str
    height: int
    weight: int
    #: PokeAPI type names; matched, never shown (the description wording is pinned).
    types: tuple[str, ...] = ()

    def describe(self) -> str:
        """Same wording as describeEntry in @pokedex/core (pinned by a golden test)."""
        size = (
            "tiny"
            if self.height < 4
            else "small"
            if self.height < 8
            else "medium-sized"
            if self.height < 15
            else "large"
            if self.height < 25
            else "huge"
        )
        shape = SHAPE_WORDS.get(self.shape, self.shape)
        where = f" Lives in {HABITAT_WORDS.get(self.habitat, self.habitat)}." if self.habitat else ""
        article = "an" if shape[:1] in "aeiou" else "a"
        name = " ".join(part.capitalize() for part in self.name.split("-"))
        head = f"{name}: a {size} {self.color} creature with {article} {shape} (the {self.genus})."
        return f"{head}{where} {self.text}".strip()


def load(path: str | Path | None = None) -> tuple[str, list[VisualEntry]]:
    """The index at DESCRIBE_INDEX (e.g. the app's real public/visual-index.json) or the fixture copy."""
    raw = json.loads(Path(path or os.environ.get("DESCRIBE_INDEX") or DATA).read_text())
    return raw["source"], [VisualEntry(**e) for e in raw["entries"]]


class DescribeHit(BaseModel):
    id: int
    name: str
    score: float
    description: str


class DescribeAnswer(BaseModel):
    text: str
    cited: list[str]
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    latency_ms: float


class DescribeResult(BaseModel):
    source: str
    hits: list[DescribeHit]
    answer: DescribeAnswer | None
    #: Why there is no answer: "off", "not-asked", "ungrounded", "malformed", "timeout" or "unavailable".
    answer_status: str


def answer_schema(names: list[str]) -> dict:
    return {
        "type": "object",
        "properties": {
            "answer": {"type": "string", "maxLength": 400},
            "cited": {"type": "array", "items": {"type": "string", "enum": names}},
        },
        "required": ["answer", "cited"],
        "additionalProperties": False,
    }


_NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def ground(
    answer: str, cited: list[str], retrieved: list[str], catalogue: set[str]
) -> tuple[bool, list[str]]:
    """True when every citation was retrieved and the text names no other catalogue species.

    Names that are also ordinary words would be false alarms, so only names
    longer than three letters count as mentions.
    """
    kept = list(dict.fromkeys(cited))
    if not kept or any(name not in retrieved for name in kept):
        return False, kept
    mentioned = {w for w in _NAME.findall(answer.lower()) if w in catalogue and len(w) > 3}
    return mentioned <= set(kept), kept


@dataclass
class Answerer:
    """Writes the answer with any OpenAI-compatible server (Ollama, llama.cpp, vLLM)."""

    provider: str
    model: str
    client: OpenAICompatibleClient
    system: str = SYSTEM
    #: What the context lines are called in the prompt.
    context_label: str = "Descriptions"

    def _body(self, question: str, hits: list[DescribeHit]) -> dict:
        names = [h.name for h in hits]
        body: dict = {
            "model": self.model,
            "temperature": 0,
            "messages": [
                {"role": "system", "content": self.system},
                {
                    "role": "user",
                    "content": f"Question: {question}\n\n{self.context_label}:\n"
                    + "\n".join(f"- {h.description}" for h in hits),
                },
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "answer", "strict": True, "schema": answer_schema(names)},
            },
        }
        if self.provider == "ollama":
            body["reasoning_effort"] = "none"
        return body

    def _parse(self, raw: str) -> tuple[str, list[str]]:
        try:
            parsed = json.loads(raw)
            return str(parsed["answer"]).strip(), [str(n) for n in parsed["cited"]]
        except (KeyError, IndexError, TypeError, ValueError) as e:
            raise ProviderError("malformed", f"{self.provider}:{self.model}: no answer JSON") from e

    def answer(self, question: str, hits: list[DescribeHit]) -> tuple[str, list[str], int, int, float]:
        before = (self.client.stats.input_tokens, self.client.stats.output_tokens)
        start = time.perf_counter()
        data = self.client.post("/chat/completions", self._body(question, hits))
        latency = (time.perf_counter() - start) * 1000
        try:
            raw = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as e:
            raise ProviderError("malformed", f"{self.provider}:{self.model}: no message") from e
        text, cited = self._parse(raw)
        return (
            text,
            cited,
            self.client.stats.input_tokens - before[0],
            self.client.stats.output_tokens - before[1],
            round(latency, 2),
        )

    def stream(self, question: str, hits: list[DescribeHit]) -> Iterator[tuple[str, object]]:
        """("delta", text) while the answer arrives, then ("done", StreamedAnswer).

        Raises ProviderError if the model fails, also after some deltas.
        """
        before = (self.client.stats.input_tokens, self.client.stats.output_tokens)
        start = time.perf_counter()
        first: float | None = None
        field = JsonStringField("answer")
        raw: list[str] = []
        for chunk in self.client.stream("/chat/completions", self._body(question, hits)):
            for choice in chunk.get("choices") or []:
                piece = (choice.get("delta") or {}).get("content") or ""
                if not piece:
                    continue
                raw.append(piece)
                text = field.feed(piece)
                if text:
                    if first is None:
                        first = (time.perf_counter() - start) * 1000
                    yield "delta", text
        latency = (time.perf_counter() - start) * 1000
        text, cited = self._parse("".join(raw))
        yield (
            "done",
            StreamedAnswer(
                text=text,
                cited=cited,
                input_tokens=self.client.stats.input_tokens - before[0],
                output_tokens=self.client.stats.output_tokens - before[1],
                latency_ms=round(latency, 2),
                ttft_ms=round(first if first is not None else latency, 2),
            ),
        )


@dataclass
class StreamedAnswer:
    text: str
    cited: list[str]
    input_tokens: int
    output_tokens: int
    latency_ms: float
    #: Time to the first character of the answer.
    ttft_ms: float


@dataclass
class Describer:
    source: str
    entries: list[VisualEntry]
    embedder: Embedder | None = None
    answerer: Answerer | None = None
    #: How many retrieved descriptions the model reads.
    context: int = 5

    def __post_init__(self) -> None:
        self.embedder = self.embedder or HashingEmbedder()
        self.texts = [e.describe() for e in self.entries]
        # What is searched: the description plus the types ("lightning" finds
        # electric species even though no description says so).
        searched = [f"{t} {' '.join(e.types)}".strip() for t, e in zip(self.texts, self.entries, strict=True)]
        self.bm25 = BM25([terms(t) for t in searched])
        self.vectors = self.embedder.embed(searched)
        self.names = {e.name for e in self.entries}

    def retrieve(self, question: str, k: int = 10) -> list[DescribeHit]:
        lexical = self.bm25.scores(terms(question))
        query = self.embedder.embed_query(question)
        dense = [cosine(query, v) for v in self.vectors]
        fused = [0.0] * len(self.entries)
        for scores in (lexical, dense):
            order = sorted(range(len(scores)), key=lambda i: -scores[i])
            for rank, i in enumerate(order):
                if scores[i] > 0:
                    fused[i] += 1 / (RRF_K + rank + 1)
        top = sorted(
            (i for i in range(len(fused)) if fused[i] > 0), key=lambda i: (-fused[i], self.entries[i].id)
        )
        return [
            DescribeHit(
                id=self.entries[i].id,
                name=self.entries[i].name,
                score=round(fused[i], 6),
                description=self.texts[i],
            )
            for i in top[:k]
        ]

    def describe(self, question: str, k: int = 10, want_answer: bool = True) -> DescribeResult:
        """Retrieval and the optional answer, each in its own span (no question text is recorded)."""
        with tracer.start_as_current_span("describe.retrieve") as span:
            hits = self.retrieve(question, k)
            span.set_attribute("describe.hits", len(hits))
        if not want_answer:
            return DescribeResult(source=self.source, hits=hits, answer=None, answer_status="not-asked")
        if self.answerer is None or not hits:
            return DescribeResult(source=self.source, hits=hits, answer=None, answer_status="off")
        with tracer.start_as_current_span("describe.generate") as span:
            start_model_call(span, self.answerer.provider, self.answerer.model)
            result = self._answer(question, hits)
            span.set_attribute("describe.answer_status", result.answer_status)
            if result.answer_status == "ungrounded":
                fell_back(span)
            elif result.answer_status != "ok":
                failed_model_call(span, result.answer_status)
            if result.answer:
                finish_model_call(
                    span,
                    provider=result.answer.provider,
                    response_model=result.answer.model,
                    input_tokens=result.answer.input_tokens,
                    output_tokens=result.answer.output_tokens,
                    latency_ms=result.answer.latency_ms,
                )
            return result

    def _answer(self, question: str, hits: list[DescribeHit]) -> DescribeResult:
        assert self.answerer is not None
        context = hits[: self.context]
        try:
            text, cited, tin, tout, ms = self.answerer.answer(question, context)
        except ProviderError as e:
            return DescribeResult(source=self.source, hits=hits, answer=None, answer_status=e.kind)
        ok, cited = ground(text, cited, [h.name for h in context], self.names)
        if not ok:
            return DescribeResult(source=self.source, hits=hits, answer=None, answer_status="ungrounded")
        answer = DescribeAnswer(
            text=text,
            cited=cited,
            provider=self.answerer.provider,
            model=self.answerer.model,
            input_tokens=tin,
            output_tokens=tout,
            latency_ms=ms,
        )
        return DescribeResult(source=self.source, hits=hits, answer=answer, answer_status="ok")
