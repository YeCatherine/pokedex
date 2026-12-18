import pytest
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from pokedex_search import corpus, tracing
from pokedex_search.search import Searcher

_exporter = InMemorySpanExporter()
tracing.setup(processor=SimpleSpanProcessor(_exporter))


@pytest.fixture(scope="session")
def catalogue():
    return corpus.load()


@pytest.fixture(scope="session")
def searcher(catalogue):
    return Searcher(catalogue)


@pytest.fixture
def spans():
    _exporter.clear()
    yield _exporter
    _exporter.clear()
