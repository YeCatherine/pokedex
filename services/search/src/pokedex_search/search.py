"""Hybrid search: structured filters, BM25 and vector retrieval, fused and re-ranked."""

from __future__ import annotations

import time
from dataclasses import dataclass, field

from opentelemetry import trace
from pydantic import BaseModel

from .bm25 import BM25
from .corpus import Creature
from .embed import Embedder, HashingEmbedder, cosine
from .gateway.decision import DecisionModel
from .gateway.openai_compat import ProviderError
from .gateway.rerank import Candidate, Reranker
from .gateway.telemetry import finish_model_call, start_model_call
from .query import ParsedQuery, parse
from .text import edit_distance, terms

tracer = trace.get_tracer("pokedex_search")

#: Reciprocal rank fusion constant (Cormack et al., 2009).
RRF_K = 60


def reciprocal_rank_fusion(rankings: list[list[int]]) -> dict[int, float]:
    """Each ranked list adds 1 / (RRF_K + rank) to its documents; shared by every index here."""
    fused: dict[int, float] = {}
    for ranked in rankings:
        for rank, i in enumerate(ranked):
            fused[i] = fused.get(i, 0.0) + 1 / (RRF_K + rank + 1)
    return fused


class Hit(BaseModel):
    #: Catalogue id (for pictures).
    id: int
    name: str
    score: float
    why: list[str]


class LLMCall(BaseModel):
    """The one model call a search may make, as recorded in its trace."""

    provider: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float | None = None
    latency_ms: float = 0.0
    error: str | None = None


class SearchResult(BaseModel):
    query: str
    parsed: ParsedQuery
    hits: list[Hit]
    timings_ms: dict[str, float]
    #: The decision model's intent, when one is configured.
    route: str | None = None
    llm: LLMCall | None = None
    #: How many creatures each type would give with the other filters kept (for refining).
    facets: dict[str, int] = {}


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
    #: Decides which questions go to the re-ranker; both are optional.
    router: DecisionModel | None = None
    reranker: Reranker | None = None
    rerank_top: int = 8

    def __post_init__(self) -> None:
        texts = [c.text() for c in self.catalogue]
        self.bm25 = BM25([terms(t) for t in texts])
        self.vectors = self.embedder.embed(texts)

    def search(self, query: str, k: int = 10, refine: dict | None = None) -> SearchResult:
        """`refine` replaces parsed filter fields (the person edited the filter).

        The words used for ranking still come from the query.
        """
        timings: dict[str, float] = {}

        def timed(name: str):
            return _Timer(name, timings)

        with tracer.start_as_current_span("search.parse") as span, timed("parse"):
            parsed = parse(query, self.catalogue) if self.options.parser else ParsedQuery(text=query)
            if refine:
                parsed = ParsedQuery.model_validate({**parsed.model_dump(), **refine})
            span.set_attribute("search.structured", parsed.structured())
        with tracer.start_as_current_span("search.filter"), timed("filter"):
            pool = [i for i, c in enumerate(self.catalogue) if _matches(c, parsed)]
            any_type = parsed.model_copy(update={"types": []})
            facets: dict[str, int] = {}
            for c in self.catalogue:
                if _matches(c, any_type):
                    for t in c.types:
                        facets[t] = facets.get(t, 0) + 1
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
                q = self.embedder.embed_query(text)
                similarity = {i: cosine(q, self.vectors[i]) for i in pool}
                ranked = sorted((i for i in pool if similarity[i] > 0.05), key=lambda i: -similarity[i])
                rankings.append(ranked)
                for i in ranked[:3]:
                    why[i].append("similar wording")
        with tracer.start_as_current_span("search.fuse"), timed("fuse"):
            for i, fused in reciprocal_rank_fusion(rankings).items():
                scores[i] += fused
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
        route, llm = None, None
        if self.router is not None:
            with tracer.start_as_current_span("gateway.decide") as span, timed("decide"):
                decision = self.router.decide(query)
                span.set_attribute("decision.intent", decision.intent)
                span.set_attribute("decision.confidence", decision.confidence)
            route = decision.intent
            if decision.needs_llm and self.reranker is not None and not parsed.sort_by and len(order) > 1:
                order, llm = self._rerank(query, order, why, timed)
        hits = [
            Hit(id=self.catalogue[i].id, name=self.catalogue[i].name, score=round(scores[i], 4), why=why[i])
            for i in order[:k]
        ]
        return SearchResult(
            query=query, parsed=parsed, hits=hits, timings_ms=timings, route=route, llm=llm, facets=facets
        )

    def _rerank(
        self, query: str, order: list[int], why: dict[int, list[str]], timed
    ) -> tuple[list[int], LLMCall]:
        assert self.reranker is not None
        top = order[: self.rerank_top]
        provider, model = self.reranker.provider, self.reranker.model
        with tracer.start_as_current_span("gateway.rerank") as span, timed("rerank"):
            start_model_call(span, provider, model)
            span.set_attribute("rerank.candidates", len(top))
            try:
                candidates = [Candidate(self.catalogue[i].name, self.catalogue[i].text()) for i in top]
                result = self.reranker.rerank(query, candidates)
            except ProviderError as e:
                span.record_exception(e)
                span.set_attribute("error.type", e.kind)
                span.set_attribute("rerank.fallback", "retrieval order kept")
                return order, LLMCall(provider=provider, model=model, error=e.kind)
            finish_model_call(
                span,
                provider=provider,
                response_model=result.model,
                input_tokens=result.input_tokens,
                output_tokens=result.output_tokens,
                latency_ms=result.latency_ms,
                cost=result.cost_usd,
            )
        by_name = {self.catalogue[i].name: i for i in top}
        reranked = [by_name[name] for name in result.order] + order[len(top) :]
        why[reranked[0]].append(f"ranked first by {model}")
        call = LLMCall(
            provider=provider,
            model=result.model,
            input_tokens=result.input_tokens,
            output_tokens=result.output_tokens,
            cost_usd=result.cost_usd,
            latency_ms=result.latency_ms,
        )
        return reranked, call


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
