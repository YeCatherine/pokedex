"""HTTP API: POST /search, POST /search/stream, POST /describe, GET /health."""

from __future__ import annotations

import json
import os
from collections.abc import Iterator

from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from opentelemetry import trace
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from pydantic import BaseModel, Field

from . import answer as answers
from . import corpus, describe, tracing
from .gateway.decision import DecisionModel
from .gateway.providers import client_for, embedder_from_spec, reranker_from_spec
from .query import Stat
from .search import Searcher, SearchResult

tracing.setup()
tracer = trace.get_tracer("pokedex_search")
propagator = TraceContextTextMapPropagator()


class Refine(BaseModel):
    """The filter as the person edited it; a field left out keeps what the question said."""

    model_config = {"extra": "forbid"}

    names: list[str] | None = None
    types: list[str] | None = Field(None, max_length=2)
    move: str | None = None
    ability: str | None = None
    min_stats: dict[Stat, int] | None = None
    sort_by: Stat | None = None
    evolves_from: str | None = None
    evolves_into: str | None = None
    evolves_with_item: bool | None = None


class SearchRequest(BaseModel):
    q: str = Field(min_length=1, max_length=200)
    k: int = Field(10, ge=1, le=30)
    filter: Refine | None = None
    #: Also write a short answer grounded in the hits.
    answer: bool = False


class SearchResponse(SearchResult):
    trace_id: str
    answer: answers.SearchAnswerText | None = None
    #: "not-asked", "ok", "no-matches", or why the model answer was replaced by the facts answer.
    answer_status: str = "not-asked"


class DescribeRequest(BaseModel):
    q: str = Field(min_length=1, max_length=200)
    k: int = Field(10, ge=1, le=30)
    answer: bool = True


class DescribeResponse(describe.DescribeResult):
    trace_id: str


def describer_from_env() -> describe.Describer:
    """DESCRIBE_INDEX picks the index; DESCRIBE_LLM (e.g. ollama:qwen3:1.7b) turns written answers on."""
    source, entries = describe.load()
    spec = os.environ.get("DESCRIBE_LLM", "")
    answerer = None
    if spec:
        provider, _, model = spec.partition(":")
        answerer = describe.Answerer(provider, model, client_for(provider))
    return describe.Describer(
        source, entries, embedder=embedder_from_spec(os.environ.get("SEARCH_EMBEDDER", "")), answerer=answerer
    )


_EMPTY = {"names": [], "types": [], "min_stats": {}, "evolves_with_item": False}


def _cleared(refine: dict) -> dict:
    """A field sent as null clears it: empty list, map or false where the filter has no null."""
    return {k: _EMPTY.get(k) if v is None and k in _EMPTY else v for k, v in refine.items()}


def answerer_from_env(catalogue: list) -> answers.SearchAnswerer:
    """SEARCH_ANSWER_LLM (e.g. ollama:qwen3:1.7b) lets a local model write answers; else facts answers."""
    spec = os.environ.get("SEARCH_ANSWER_LLM", "")
    model = None
    if spec:
        provider, _, name = spec.partition(":")
        model = describe.Answerer(
            provider, name, client_for(provider), system=answers.SYSTEM, context_label="Facts"
        )
    return answers.SearchAnswerer(catalogue, model=model)


def _sse(kind: str, payload: dict) -> str:
    return f"event: {kind}\ndata: {json.dumps(payload, separators=(',', ':'))}\n\n"


def create_app(
    searcher: Searcher | None = None,
    describer: describe.Describer | None = None,
    answerer: answers.SearchAnswerer | None = None,
) -> FastAPI:
    app = FastAPI(title="Pokédex search", version="0.1.0")
    # SEARCH_EMBEDDER: hashing (default), ollama:<model>, llamacpp:<model> or vllm:<model>.
    if searcher is None:
        catalogue = corpus.load()
        # SEARCH_RERANKER: empty (off), ollama:<model>, llamacpp:<model>, vllm:<model> or anthropic:<model>.
        reranker = reranker_from_spec(os.environ.get("SEARCH_RERANKER", ""))
        searcher = Searcher(
            catalogue,
            embedder=embedder_from_spec(os.environ.get("SEARCH_EMBEDDER", "")),
            router=DecisionModel(catalogue) if reranker else None,
            reranker=reranker,
        )
    engine = searcher
    looks = describer or describer_from_env()
    writer = answerer or answerer_from_env(engine.catalogue)

    @app.get("/health")
    def health() -> dict[str, str | int]:
        return {"status": "ok", "documents": len(engine.catalogue), "embedder": engine.embedder.name}

    @app.post("/search", response_model=SearchResponse)
    def search(body: SearchRequest, request: Request) -> SearchResponse:
        context = propagator.extract(carrier=dict(request.headers))
        with tracer.start_as_current_span("search", context=context) as span:
            span.set_attribute("search.query_length", len(body.q))
            refine = _cleared(body.filter.model_dump(exclude_unset=True)) if body.filter else None
            result = engine.search(body.q, body.k, refine=refine)
            span.set_attribute("search.hits", len(result.hits))
            span.set_attribute("search.structured", result.parsed.structured())
            span.set_attribute("search.refined", bool(refine))
            text, status = (None, "not-asked")
            if body.answer:
                text, status = writer.answer(body.q, result)
                span.set_attribute("search.answer_status", status)
            trace_id = format(span.get_span_context().trace_id, "032x")
        return SearchResponse(**result.model_dump(), trace_id=trace_id, answer=text, answer_status=status)

    @app.post("/search/stream")
    def search_stream(body: SearchRequest, request: Request) -> StreamingResponse:
        """Server-sent events: `hits` (the search result), `delta` (draft answer text), `final`.

        The search runs before the response starts, so a bad query still gets
        a 422. Stopping the request stops the model: the server closes this
        generator, which closes the request to the model server.
        """
        context = propagator.extract(carrier=dict(request.headers))
        with tracer.start_as_current_span("search", context=context) as span:
            span.set_attribute("search.query_length", len(body.q))
            span.set_attribute("search.streamed", True)
            refine = _cleared(body.filter.model_dump(exclude_unset=True)) if body.filter else None
            result = engine.search(body.q, body.k, refine=refine)
            span.set_attribute("search.hits", len(result.hits))
            span.set_attribute("search.refined", bool(refine))
            trace_id = format(span.get_span_context().trace_id, "032x")
            parent = trace.set_span_in_context(span)
        head = SearchResponse(**result.model_dump(), trace_id=trace_id, answer_status="pending")

        def events() -> Iterator[str]:
            yield _sse("hits", head.model_dump(mode="json"))
            for kind, payload in writer.stream(body.q, result, context=parent):
                yield _sse(kind, payload)

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"cache-control": "no-store", "x-accel-buffering": "no"},
        )

    @app.post("/describe", response_model=DescribeResponse)
    def describe_it(body: DescribeRequest, request: Request) -> DescribeResponse:
        context = propagator.extract(carrier=dict(request.headers))
        with tracer.start_as_current_span("describe", context=context) as span:
            span.set_attribute("describe.query_length", len(body.q))
            result = looks.describe(body.q, body.k, body.answer)
            span.set_attribute("describe.hits", len(result.hits))
            span.set_attribute("describe.answer_status", result.answer_status)
            trace_id = format(span.get_span_context().trace_id, "032x")
        return DescribeResponse(**result.model_dump(), trace_id=trace_id)

    return app


app = create_app()
