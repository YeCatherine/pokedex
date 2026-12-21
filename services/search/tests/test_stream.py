"""Streaming answers: the draft arrives as the model writes it, the final answer is the checked one."""

from __future__ import annotations

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from pokedex_search import answer as answers
from pokedex_search import describe
from pokedex_search.app import create_app
from pokedex_search.gateway.openai_compat import OpenAICompatibleClient
from pokedex_search.gateway.stream_json import JsonStringField

BACKSLASH = chr(92)


class Upstream(httpx.SyncByteStream):
    """An OpenAI-compatible SSE body, sent in small pieces; records whether the caller closed it."""

    def __init__(self, reply: dict | None, piece: int = 7, fail_after: int | None = None) -> None:
        self.closed = False
        self.sent = 0
        text = json.dumps(reply) if reply is not None else ""
        self.events = [
            {"choices": [{"delta": {"content": text[i : i + piece]}}]} for i in range(0, len(text), piece)
        ]
        self.events.append({"choices": [], "usage": {"prompt_tokens": 210, "completion_tokens": 31}})
        self.fail_after = fail_after

    def __iter__(self):
        for n, event in enumerate(self.events):
            if self.fail_after is not None and n == self.fail_after:
                raise httpx.ReadError("connection reset")
            self.sent += 1
            yield f"data: {json.dumps(event)}\n\n".encode()
        yield b"data: [DONE]\n\n"

    def close(self) -> None:
        self.closed = True


def streaming_model(upstream: Upstream, status: int = 200) -> describe.Answerer:
    def handler(request: httpx.Request) -> httpx.Response:
        handler.seen = json.loads(request.content)
        if status != 200:
            return httpx.Response(status, json={"error": "down"})
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=upstream)

    client = OpenAICompatibleClient("http://llm.test/v1", transport=httpx.MockTransport(handler))
    m = describe.Answerer("ollama", "tiny", client, system=answers.SYSTEM, context_label="Facts")
    m.handler = handler
    return m


def events(response) -> list[tuple[str, dict]]:
    out, kind = [], None
    for line in response.iter_lines():
        if line.startswith("event: "):
            kind = line[len("event: ") :]
        elif line.startswith("data: "):
            out.append((kind, json.loads(line[len("data: ") :])))
    return out


def test_the_answer_field_is_decoded_as_it_arrives_escapes_included():
    # json.dumps escapes the quotes, the backslash and (ASCII only) the accented letters.
    value = 'Ripplet is "quick" / fast ' + BACKSLASH + " été (75)."
    raw = json.dumps({"answer": value, "cited": ["ripplet"]})
    assert BACKSLASH + "u" in raw
    field = JsonStringField("answer")
    out = "".join(field.feed(raw[i : i + 3]) for i in range(0, len(raw), 3))
    assert out == value
    assert field.done


def test_hits_come_first_then_the_draft_then_the_checked_answer(searcher, catalogue, spans):
    result = searcher.search("fast water creatures", 10)
    top = {c.name: c for c in catalogue}[result.hits[0].name]
    reply = {"answer": f"{top.name} is the fastest ({top.stats['speed']}).", "cited": [top.name]}
    m = streaming_model(Upstream(reply))
    client = TestClient(create_app(searcher=searcher, answerer=answers.SearchAnswerer(catalogue, model=m)))
    with client.stream("POST", "/search/stream", json={"q": "fast water creatures", "k": 5}) as res:
        assert res.status_code == 200
        assert res.headers["content-type"].startswith("text/event-stream")
        got = events(res)
    kinds = [k for k, _ in got]
    assert kinds[0] == "hits" and kinds[-1] == "final"
    assert kinds.count("delta") >= 3, "the draft should arrive in several pieces"
    assert got[0][1]["hits"][0]["name"] == top.name and got[0][1]["trace_id"]
    draft = "".join(d["text"] for k, d in got if k == "delta")
    final = got[-1][1]
    assert draft == reply["answer"]
    assert final["answer_status"] == "ok" and final["answer"]["source"] == "model"
    assert final["answer"]["text"] == reply["answer"]
    assert (final["answer"]["input_tokens"], final["answer"]["output_tokens"]) == (210, 31)
    assert m.handler.seen["stream"] is True
    span = next(s for s in spans.get_finished_spans() if s.name == "search.answer")
    assert span.attributes["pokedex.llm.streamed"] is True
    assert span.attributes["pokedex.llm.ttft_ms"] >= 0
    assert span.attributes["gen_ai.usage.output_tokens"] == 31


@pytest.mark.parametrize("draft", ["speed 999", "94 HP and 79 speed"])
def test_an_ungrounded_draft_is_replaced_by_the_facts(searcher, catalogue, draft):
    result = searcher.search("fast water creatures", 10)
    top = result.hits[0].name
    assert top == "ripplet"  # 79 HP, speed 94
    m = streaming_model(Upstream({"answer": f"{top} has {draft}.", "cited": [top]}))
    client = TestClient(create_app(searcher=searcher, answerer=answers.SearchAnswerer(catalogue, model=m)))
    with client.stream("POST", "/search/stream", json={"q": "fast water creatures"}) as res:
        got = events(res)
    assert any(k == "delta" for k, _ in got)
    final = got[-1][1]
    assert final["answer_status"] == "ungrounded"
    assert draft not in final["answer"]["text"]
    assert final["answer"]["source"] == "facts" and "999" not in final["answer"]["text"]


def test_a_connection_lost_mid_answer_ends_with_the_facts(searcher, catalogue):
    result = searcher.search("fast water creatures", 10)
    top = result.hits[0].name
    m = streaming_model(Upstream({"answer": f"{top} is quick and agile.", "cited": [top]}, fail_after=2))
    client = TestClient(create_app(searcher=searcher, answerer=answers.SearchAnswerer(catalogue, model=m)))
    with client.stream("POST", "/search/stream", json={"q": "fast water creatures"}) as res:
        got = events(res)
    assert got[-1][0] == "final"
    assert got[-1][1]["answer_status"] == "unavailable"
    assert got[-1][1]["answer"]["source"] == "facts"


def test_without_a_model_the_stream_is_hits_then_the_facts(searcher, catalogue):
    client = TestClient(create_app(searcher=searcher, answerer=answers.SearchAnswerer(catalogue)))
    with client.stream("POST", "/search/stream", json={"q": "fast water creatures"}) as res:
        got = events(res)
    assert [k for k, _ in got] == ["hits", "final"]
    assert got[-1][1]["answer"]["source"] == "facts"


def test_stopping_the_stream_closes_the_model_request(searcher, catalogue):
    result = searcher.search("fast water creatures", 10)
    top = result.hits[0].name
    upstream = Upstream({"answer": f"{top} " + "is quick " * 40, "cited": [top]}, piece=4)
    m = streaming_model(upstream)
    stream = answers.SearchAnswerer(catalogue, model=m).stream("fast water creatures", result)
    first = next(stream)
    assert first[0] == "delta"
    stream.close()  # what the server does when the browser stops reading
    assert upstream.closed
    assert upstream.sent < len(upstream.events)
