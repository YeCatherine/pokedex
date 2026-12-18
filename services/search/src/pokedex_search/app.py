"""HTTP API: POST /search, GET /health."""

from __future__ import annotations

from fastapi import FastAPI, Request
from opentelemetry import trace
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from pydantic import BaseModel, Field

from . import corpus, tracing
from .search import Searcher, SearchResult

tracing.setup()
tracer = trace.get_tracer("pokedex_search")
propagator = TraceContextTextMapPropagator()


class SearchRequest(BaseModel):
    q: str = Field(min_length=1, max_length=200)
    k: int = Field(10, ge=1, le=30)


class SearchResponse(SearchResult):
    trace_id: str


def create_app(searcher: Searcher | None = None) -> FastAPI:
    app = FastAPI(title="Pokédex search", version="0.1.0")
    engine = searcher or Searcher(corpus.load())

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

    return app


app = create_app()
