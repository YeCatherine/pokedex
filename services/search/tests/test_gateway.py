"""Model Gateway: the OpenAI-compatible client against recorded server answers (no model needed)."""

from __future__ import annotations

import json
import math

import httpx
import pytest

from pokedex_search import corpus
from pokedex_search.embed import HashingEmbedder
from pokedex_search.gateway.openai_compat import (
    OpenAICompatibleClient,
    OpenAICompatibleEmbedder,
    ProviderError,
)
from pokedex_search.gateway.providers import client_for, embedder_from_spec
from pokedex_search.search import Searcher


def server(handler):
    seen: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    return httpx.MockTransport(record), seen


def embeddings_answer(request: httpx.Request) -> httpx.Response:
    body = json.loads(request.content)
    # Answer out of order: the client must sort by index.
    data = [{"index": i, "embedding": [float(len(t)), 1.0, 0.0]} for i, t in enumerate(body["input"])]
    return httpx.Response(200, json={"data": list(reversed(data)), "usage": {"prompt_tokens": 7}})


def embedder(model: str, handler=embeddings_answer, **kw) -> tuple[OpenAICompatibleEmbedder, list]:
    transport, seen = server(handler)
    client = OpenAICompatibleClient("http://models.test/v1", transport=transport, **kw)
    return OpenAICompatibleEmbedder("ollama", model, client, batch=2), seen


def test_embeds_in_batches_in_order_and_normalises():
    e, seen = embedder("all-minilm")
    vectors = e.embed(["a", "bbb", "cc"])
    assert len(seen) == 2  # batch of 2, then 1
    assert [round(v[0] / v[1], 3) for v in vectors] == [1.0, 3.0, 2.0]
    assert all(math.isclose(sum(x * x for x in v), 1.0) for v in vectors)
    assert str(seen[0].url) == "http://models.test/v1/embeddings"
    assert json.loads(seen[0].content) == {"model": "all-minilm", "input": ["a", "bbb"]}
    assert e.client.stats.input_tokens == 14


def test_uses_the_query_and_document_prefixes_a_model_was_trained_with():
    e, seen = embedder("nomic-embed-text:latest")
    e.embed(["ripplet"])
    e.embed_query("water")
    assert json.loads(seen[0].content)["input"] == ["search_document: ripplet"]
    assert json.loads(seen[1].content)["input"] == ["search_query: water"]


@pytest.mark.parametrize(
    ("handler", "kind"),
    [
        (lambda r: httpx.Response(500, text="boom"), "unavailable"),
        (lambda r: httpx.Response(200, text="not json"), "malformed"),
        (lambda r: httpx.Response(200, json={"data": []}), "malformed"),
        (lambda r: (_ for _ in ()).throw(httpx.ConnectError("refused")), "unavailable"),
        (lambda r: (_ for _ in ()).throw(httpx.ReadTimeout("slow")), "timeout"),
    ],
)
def test_reports_a_failing_server_with_a_stable_kind(handler, kind):
    e, _ = embedder("all-minilm", handler)
    with pytest.raises(ProviderError) as error:
        e.embed_query("ghost")
    assert error.value.kind == kind


def test_builds_providers_from_one_string():
    assert isinstance(embedder_from_spec("hashing"), HashingEmbedder)
    e = embedder_from_spec("llamacpp:nomic-embed-text", env={"LLAMACPP_URL": "http://gpu.test:9000/v1"})
    assert e.name == "llamacpp:nomic-embed-text"
    assert e.client.base_url == "http://gpu.test:9000/v1"
    assert client_for("ollama", env={}).base_url == "http://127.0.0.1:11434/v1"
    assert client_for("transformersjs", env={}).base_url == "http://127.0.0.1:5330/v1"
    with pytest.raises(ValueError):
        embedder_from_spec("nomic-embed-text")
    with pytest.raises(ValueError):
        embedder_from_spec("openai:text-embedding-3-small")


def test_vllm_sends_its_api_key():
    transport, seen = server(embeddings_answer)
    env = {"VLLM_URL": "http://vllm.test/v1", "VLLM_API_KEY": "test-key"}
    client = client_for("vllm", env=env, transport=transport)
    OpenAICompatibleEmbedder("vllm", "BAAI/bge-small-en-v1.5", client).embed_query("ghost")
    assert seen[0].headers["authorization"] == "Bearer test-key"
    assert str(seen[0].url) == "http://vllm.test/v1/embeddings"


def test_search_embeds_the_query_with_the_query_method():
    calls: list[str] = []

    class Recording(HashingEmbedder):
        def embed_query(self, text: str) -> list[float]:
            calls.append(text)
            return super().embed_query(text)

    Searcher(corpus.load(), embedder=Recording()).search("a creature that glows in the dark", 3)
    assert len(calls) == 1
