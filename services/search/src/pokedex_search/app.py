"""HTTP API: POST /search, GET /health."""

from __future__ import annotations

import os

from fastapi import FastAPI, Request
from opentelemetry import trace
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from pydantic import BaseModel, Field

from . import corpus, describe, tracing
from .gateway.decision import DecisionModel
from .gateway.providers import client_for, embedder_from_spec, reranker_from_spec
from .search import Searcher, SearchResult

tracing.setup()
tracer = trace.get_tracer("pokedex_search")
propagator = TraceContextTextMapPropagator()


class SearchRequest(BaseModel):
    q: str = Field(min_length=1, max_length=200)
    k: int = Field(10, ge=1, le=30)


class SearchResponse(SearchResult):
    trace_id: str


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


def create_app(searcher: Searcher | None = None, describer: describe.Describer | None = None) -> FastAPI:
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

    @app.get("/health")
    def health() -> dict[str, str | int]:
        return {"status": "ok", "documents": len(engine.catalogue), "embedder": engine.embedder.name}

    @app.post("/search", response_model=SearchResponse)
    def search(body: SearchRequest, request: Request) -> SearchResponse:
        context = propagator.extract(carrier=dict(request.headers))
        with tracer.start_as_current_span("search", context=context) as span:
            span.set_attribute("search.query_length", len(body.q))
            result = engine.search(body.q, body.k)
            span.set_attribute("search.hits", len(result.hits))
            span.set_attribute("search.structured", result.parsed.structured())
            trace_id = format(span.get_span_context().trace_id, "032x")
        return SearchResponse(**result.model_dump(), trace_id=trace_id)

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
