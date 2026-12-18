"""Hybrid search: structured filters, BM25 and vector retrieval, fused and re-ranked."""

from __future__ import annotations

import time
from dataclasses import dataclass, field

from opentelemetry import trace
from pydantic import BaseModel

from .bm25 import BM25
from .corpus import Creature
from .embed import Embedder, HashingEmbedder, cosine
from .query import ParsedQuery, parse
from .text import edit_distance, terms

tracer = trace.get_tracer("pokedex_search")

#: Reciprocal rank fusion constant (Cormack et al., 2009).
RRF_K = 60


class Hit(BaseModel):
    name: str
    score: float
    why: list[str]


class SearchResult(BaseModel):
    query: str
    parsed: ParsedQuery
    hits: list[Hit]
    timings_ms: dict[str, float]


@dataclass
class Options:
    """Which parts run; evals switch them off to measure what each adds."""

    lexical: bool = True
    vector: bool = True
    parser: bool = True
    fuzzy_names: bool = True


@dataclass
class Searcher:
    catalogue: list[Creature]
    embedder: Embedder = field(default_factory=HashingEmbedder)
    options: Options = field(default_factory=Options)

    def __post_init__(self) -> None:
        texts = [c.text() for c in self.catalogue]
        self.bm25 = BM25([terms(t) for t in texts])
        self.vectors = self.embedder.embed(texts)

    def search(self, query: str, k: int = 10) -> SearchResult:
        timings: dict[str, float] = {}

        def timed(name: str):
            return _Timer(name, timings)

        with tracer.start_as_current_span("search.parse") as span, timed("parse"):
            parsed = parse(query, self.catalogue) if self.options.parser else ParsedQuery(text=query)
            span.set_attribute("search.structured", parsed.structured())
        with tracer.start_as_current_span("search.filter"), timed("filter"):
            pool = [i for i, c in enumerate(self.catalogue) if _matches(c, parsed)]
        text = " ".join([parsed.text, *parsed.names]).strip() or query
        scores: dict[int, float] = {i: 0.0 for i in pool}
        why: dict[int, list[str]] = {i: [] for i in pool}
        if parsed.structured():
            for i in pool:
                why[i].append("matches the filter")
        rankings: list[list[int]] = []
        if self.options.lexical and terms(text):
            with tracer.start_as_current_span("search.lexical"), timed("lexical"):
                lexical = self.bm25.scores(terms(text))
                ranked = sorted((i for i in pool if lexical[i] > 0), key=lambda i: -lexical[i])
                rankings.append(ranked)
                for i in ranked[:3]:
                    why[i].append("words match")
        if self.options.vector and terms(text):
            with tracer.start_as_current_span("search.vector") as span, timed("vector"):
                span.set_attribute("search.embedder", self.embedder.name)
                q = self.embedder.embed([text])[0]
                similarity = {i: cosine(q, self.vectors[i]) for i in pool}
                ranked = sorted((i for i in pool if similarity[i] > 0.05), key=lambda i: -similarity[i])
                rankings.append(ranked)
                for i in ranked[:3]:
                    why[i].append("similar wording")
        with tracer.start_as_current_span("search.fuse"), timed("fuse"):
            for ranked in rankings:
                for rank, i in enumerate(ranked):
                    scores[i] += 1 / (RRF_K + rank + 1)
            if self.options.fuzzy_names:
                for name in parsed.names:
                    for i in pool:
                        if self.catalogue[i].name == name:
                            scores[i] += 1.0
                            why[i].append("name")
                for token in terms(query):
                    for i in pool:
                        d = edit_distance(token, self.catalogue[i].name, 2)
                        if 0 < d <= 2 and len(token) >= 5:
                            scores[i] += 0.5 / d
                            why[i].append("name, spelled differently")
            order = sorted(pool, key=lambda i: (-scores[i], self.catalogue[i].id))
            if parsed.sort_by:
                order = sorted(pool, key=lambda i: -_stat(self.catalogue[i], parsed.sort_by))
                for i in order[:1]:
                    why[i].append(f"highest {parsed.sort_by}")
            elif not parsed.structured():
                order = [i for i in order if scores[i] > 0]
        hits = [Hit(name=self.catalogue[i].name, score=round(scores[i], 4), why=why[i]) for i in order[:k]]
        return SearchResult(query=query, parsed=parsed, hits=hits, timings_ms=timings)


def _stat(c: Creature, stat: str) -> int:
    return {"weight": c.weight, "height": c.height}.get(stat, c.stats.get(stat, 0))


def _matches(c: Creature, p: ParsedQuery) -> bool:
    if p.types and not all(t in c.types for t in p.types):
        return False
    if p.move and p.move not in {m.name for m in c.moves}:
        return False
    if p.ability and p.ability not in c.abilities:
        return False
    if any(_stat(c, s) < v for s, v in p.min_stats.items()):
        return False
    if p.evolves_from and c.evolves_from != p.evolves_from:
        return False
    if p.evolves_into and p.evolves_into not in c.evolves_to:
        return False
    return not (p.evolves_with_item and not c.evolution_item)


class _Timer:
    def __init__(self, name: str, into: dict[str, float]) -> None:
        self.name, self.into = name, into

    def __enter__(self) -> None:
        self.start = time.perf_counter()

    def __exit__(self, *_: object) -> None:
        self.into[self.name] = round((time.perf_counter() - self.start) * 1000, 3)
