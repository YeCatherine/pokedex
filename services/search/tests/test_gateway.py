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


class _Trickle(httpx.SyncByteStream):
    """A body that arrives one chunk at a time, `gap_s` apart (each gap is a read)."""

    def __init__(self, chunks: list[bytes], gap_s: float) -> None:
        self.chunks = chunks
        self.gap_s = gap_s

    def __iter__(self):
        import time

        for chunk in self.chunks:
            time.sleep(self.gap_s)
            yield chunk


class _SlowProvider(httpx.BaseTransport):
    """Sleeps `connect_s` before answering (connect and first byte), then trickles the body."""

    def __init__(self, connect_s: float, chunks: list[bytes], gap_s: float = 0.0) -> None:
        self.connect_s = connect_s
        self.chunks = chunks
        self.gap_s = gap_s
        self.timeouts: list[dict] = []

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        import time

        self.timeouts.append(request.extensions["timeout"])
        time.sleep(self.connect_s)
        return httpx.Response(
            200, headers={"content-type": "application/json"}, stream=_Trickle(self.chunks, self.gap_s)
        )


ANSWER = json.dumps({"choices": [{"message": {"role": "assistant", "content": "Reefray is fast."}}]}).encode()


def _post_timed(provider: _SlowProvider, timeout_s: float):
    import time

    client = OpenAICompatibleClient("http://llm.test/v1", timeout_s=30.0, transport=provider)
    started = time.perf_counter()
    try:
        answer = client.post("/chat/completions", {"model": "m"}, timeout_s=timeout_s)
        return answer, time.perf_counter() - started
    except ProviderError as error:
        return error, time.perf_counter() - started


def test_a_slow_connect_plus_a_trickling_body_stop_at_the_call_deadline():
    # 0.6 s to connect, then 10 bytes-gaps of 0.15 s: each phase alone is under
    # 1 s, so per-phase timeouts never fire, yet the call would take 2.1 s.
    chunks = [ANSWER[i * len(ANSWER) // 10 : (i + 1) * len(ANSWER) // 10] for i in range(10)]
    out, took = _post_timed(_SlowProvider(0.6, chunks, gap_s=0.15), timeout_s=1.0)
    assert isinstance(out, ProviderError) and out.kind == "timeout", out
    assert took < 1.4, f"the call ran {took:.2f}s against a 1.0s deadline"


def test_an_answer_that_lands_after_the_deadline_is_a_timeout():
    out, took = _post_timed(_SlowProvider(1.2, [ANSWER]), timeout_s=1.0)
    assert isinstance(out, ProviderError) and out.kind == "timeout", out
    assert took < 1.6


def test_a_trickle_inside_the_deadline_still_answers():
    chunks = [ANSWER[: len(ANSWER) // 2], ANSWER[len(ANSWER) // 2 :]]
    out, _ = _post_timed(_SlowProvider(0.05, chunks, gap_s=0.05), timeout_s=2.0)
    assert out["choices"][0]["message"]["content"] == "Reefray is fast."


@pytest.mark.parametrize(
    ("timeout_s", "expected"),
    [
        (10.0, {"connect": 2.0, "write": 2.0, "pool": 1.0, "read": 10.0}),
        (0.5, {"connect": 0.5, "write": 0.5, "pool": 0.5, "read": 0.5}),
    ],
)
def test_each_phase_gets_a_small_cap_and_read_gets_the_time_left(timeout_s, expected):
    provider = _SlowProvider(0.0, [ANSWER])
    _post_timed(provider, timeout_s=timeout_s)
    assert provider.timeouts == [expected]
