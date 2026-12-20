"""HTTP API: POST /search, POST /search/stream, POST /describe, GET /health, and /catalogues (uploads)."""

from __future__ import annotations

import json
import os
from collections.abc import Iterator
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse
from opentelemetry import trace
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from pydantic import BaseModel, Field

from . import answer as answers
from . import corpus, describe, tracing
from .catalogues import answer as catalogue_answers
from .catalogues.index import CatalogueResult
from .catalogues.load import MAX_BYTES, MAX_COLUMNS, MAX_ERRORS_LISTED, MAX_ROWS, CatalogueFileError, RowError
from .catalogues.mapping import ColumnMapping
from .catalogues.store import MAX_CATALOGUES, Catalogue, CatalogueStore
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


class CatalogueUpload(BaseModel):
    """A file as text. `format` is sniffed when left out; `mapping` overrides the inferred one."""

    model_config = {"extra": "forbid"}

    name: str = Field(min_length=1, max_length=80)
    format: Literal["csv", "json"] | None = None
    content: str
    mapping: ColumnMapping | None = None


class CatalogueInfo(BaseModel):
    id: str
    name: str
    #: Data rows in the file, and how many of them are searchable.
    rows: int
    items: int
    skipped_rows: int
    columns: list[str]
    mapping: ColumnMapping
    #: True when the mapping was inferred from the file.
    inferred: bool
    #: The first MAX_ERRORS_LISTED row errors; error_count counts them all.
    errors: list[RowError]
    error_count: int
    build_ms: float
    limits: dict[str, int]


class CatalogueSearchRequest(BaseModel):
    q: str = Field(min_length=1, max_length=200)
    k: int = Field(10, ge=1, le=30)
    answer: bool = False


class CatalogueSearchResponse(CatalogueResult):
    catalogue_id: str
    trace_id: str
    answer: answers.SearchAnswerText | None = None
    answer_status: str = "not-asked"


LIMITS = {
    "max_bytes": MAX_BYTES,
    "max_rows": MAX_ROWS,
    "max_columns": MAX_COLUMNS,
    "max_catalogues": MAX_CATALOGUES,
}
#: The JSON envelope around a file at the limit (escaping can double it), refused before parsing.
MAX_UPLOAD_REQUEST_BYTES = 2 * MAX_BYTES + 64_000


def _info(held: Catalogue) -> CatalogueInfo:
    return CatalogueInfo(
        id=held.id,
        name=held.name,
        rows=held.rows,
        items=len(held.index.items),
        skipped_rows=held.skipped,
        columns=held.columns,
        mapping=held.mapping,
        inferred=held.inferred,
        errors=held.errors[:MAX_ERRORS_LISTED],
        error_count=len(held.errors),
        build_ms=held.build_ms,
        limits=LIMITS,
    )


def _problem(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        {"code": code, "message": message}, status_code=status, headers={"cache-control": "no-store"}
    )


def catalogue_model_from_env() -> describe.Answerer | None:
    """The same SEARCH_ANSWER_LLM as the creature answers, told it reads a customer's catalogue."""
    spec = os.environ.get("SEARCH_ANSWER_LLM", "")
    if not spec:
        return None
    provider, _, name = spec.partition(":")
    return describe.Answerer(
        provider, name, client_for(provider), system=catalogue_answers.SYSTEM, context_label="Items"
    )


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
    catalogues: CatalogueStore | None = None,
    catalogue_model: describe.Answerer | None = None,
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
    store = catalogues or CatalogueStore(
        embedder=lambda: embedder_from_spec(os.environ.get("SEARCH_EMBEDDER", ""))
    )
    catalogue_writer_model = catalogue_model if catalogue_model is not None else catalogue_model_from_env()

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

    @app.middleware("http")
    async def upload_size(request: Request, call_next):
        """Refuse an oversized upload from its Content-Length, before reading it."""
        if request.method == "POST" and request.url.path == "/catalogues":
            length = request.headers.get("content-length", "")
            if length.isdigit() and int(length) > MAX_UPLOAD_REQUEST_BYTES:
                return _problem(413, "too_large", f"The file is larger than the {MAX_BYTES:,}-byte limit.")
        return await call_next(request)

    @app.post("/catalogues", status_code=201, response_model=CatalogueInfo)
    def upload(body: CatalogueUpload, request: Request):
        """Read, validate and index a file: its id, the mapping used and every row error."""
        context = propagator.extract(carrier=dict(request.headers))
        with tracer.start_as_current_span("catalogue.create", context=context) as span:
            span.set_attribute("catalogue.bytes", len(body.content.encode()))
            try:
                held = store.add(body.name, body.content, body.format, body.mapping)
            except CatalogueFileError as e:
                span.set_attribute("error.type", e.code)
                return _problem(e.status, e.code, e.message)
            span.set_attribute("catalogue.id", held.id)
        return _info(held)

    @app.get("/catalogues/{catalogue_id}", response_model=CatalogueInfo)
    def catalogue_info(catalogue_id: str):
        held = store.get(catalogue_id)
        if held is None:
            return _problem(404, "not_found", "No catalogue with this id here. Upload the file again.")
        return _info(held)

    def _catalogue_search(catalogue_id: str, body: CatalogueSearchRequest, request: Request, streamed: bool):
        held = store.get(catalogue_id)
        if held is None:
            return None, None, None
        context = propagator.extract(carrier=dict(request.headers))
        with tracer.start_as_current_span("catalogue.search", context=context) as span:
            span.set_attribute("search.query_length", len(body.q))
            span.set_attribute("catalogue.id", held.id)
            span.set_attribute("catalogue.items", len(held.index.items))
            span.set_attribute("search.streamed", streamed)
            result = held.index.search(body.q, body.k)
            span.set_attribute("search.hits", len(result.hits))
            span.set_attribute("search.structured", result.parsed.structured())
            trace_id = format(span.get_span_context().trace_id, "032x")
            parent = trace.set_span_in_context(span)
            writer = catalogue_answers.CatalogueAnswerer(held.index, model=catalogue_writer_model)
            text, status = (None, "not-asked")
            if body.answer and not streamed:
                text, status = writer.answer(body.q, result)
                span.set_attribute("search.answer_status", status)
        head = CatalogueSearchResponse(
            **result.model_dump(),
            catalogue_id=held.id,
            trace_id=trace_id,
            answer=text,
            answer_status="pending" if streamed else status,
        )
        return head, (writer, result), parent

    @app.post("/catalogues/{catalogue_id}/search", response_model=CatalogueSearchResponse)
    def catalogue_search(catalogue_id: str, body: CatalogueSearchRequest, request: Request):
        head, _, _ = _catalogue_search(catalogue_id, body, request, streamed=False)
        if head is None:
            return _problem(404, "not_found", "No catalogue with this id here. Upload the file again.")
        return head

    @app.post("/catalogues/{catalogue_id}/search/stream")
    def catalogue_search_stream(catalogue_id: str, body: CatalogueSearchRequest, request: Request):
        """The same events as /search/stream: `hits`, `delta` (draft), `final` (checked answer)."""
        head, work, parent = _catalogue_search(catalogue_id, body, request, streamed=True)
        if head is None:
            return _problem(404, "not_found", "No catalogue with this id here. Upload the file again.")
        writer, result = work

        def events() -> Iterator[str]:
            yield _sse("hits", head.model_dump(mode="json"))
            for kind, payload in writer.stream(body.q, result, context=parent):
                yield _sse(kind, payload)

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"cache-control": "no-store", "x-accel-buffering": "no"},
        )

    return app


app = create_app()
