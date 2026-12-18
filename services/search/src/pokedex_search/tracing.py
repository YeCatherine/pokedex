"""OpenTelemetry setup: spans go to an OTLP collector when one is configured.

OTEL_EXPORTER_OTLP_ENDPOINT (e.g. http://127.0.0.1:4318) turns export on;
without it spans are created (so trace context still flows) but not sent.
Incoming W3C `traceparent` headers make this service's spans children of
the caller's span, so one request is one trace across the API and here.
"""

from __future__ import annotations

import os

from opentelemetry import trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, SpanExporter, SpanProcessor

_provider: TracerProvider | None = None


def setup(exporter: SpanExporter | None = None, processor: SpanProcessor | None = None) -> TracerProvider:
    """Installs the tracer provider once; tests pass an in-memory processor."""
    global _provider
    if _provider is None:
        _provider = TracerProvider(resource=Resource.create({"service.name": "pokedex-search"}))
        trace.set_tracer_provider(_provider)
        if exporter is None and os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT"):
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

            exporter = OTLPSpanExporter()
        if exporter is not None:
            _provider.add_span_processor(BatchSpanProcessor(exporter))
    if processor is not None:
        _provider.add_span_processor(processor)
    return _provider
