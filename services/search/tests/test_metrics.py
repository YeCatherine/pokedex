"""Ops metrics: every search, answer and stream lands in a bounded window, without its text."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_answer import model
from test_stream import Upstream, events, streaming_model

from pokedex_search import answer as answers
from pokedex_search.app import create_app
from pokedex_search.metrics import MetricsRecorder, Record, note_answer, percentile

GEAR = (Path(__file__).resolve().parents[1] / "data" / "samples" / "outdoor-gear.csv").read_text()


def ops(searcher, catalogue, m=None, writer=None):
    recorder = MetricsRecorder()
    writer = writer or answers.SearchAnswerer(catalogue, model=m)
    return TestClient(create_app(searcher=searcher, answerer=writer, metrics=recorder)), recorder


def test_percentiles_are_nearest_rank():
    values = [float(v) for v in range(1, 101)]
    assert percentile(values, 50) == 50.0
    assert percentile(values, 95) == 95.0
    assert percentile([7.0], 95) == 7.0
    assert percentile([], 50) is None


def test_the_window_is_bounded_and_keeps_the_newest():
    recorder = MetricsRecorder(capacity=3)
    for i in range(5):
        recorder.record(Record(route="search", at=float(i), stages_ms={"total": float(i)}))
    summary = recorder.summary()
    window = summary["window"]
    assert (window["capacity"], window["size"], window["total_seen"]) == (3, 3, 5)
    assert [r.at for r in recorder.records()] == [2.0, 3.0, 4.0]
    assert summary["latency_ms"]["total"] == {"count": 3, "p50": 3.0, "p95": 4.0}


def test_an_empty_window_has_no_rates_rather_than_zero():
    summary = MetricsRecorder().summary()
    assert summary["requests"]["total"] == 0
    assert summary["answers"]["fallback_rate"] is None
    assert summary["errors"]["rate"] is None
    assert summary["latency_ms"]["retrieval"] == {"count": 0, "p50": None, "p95": None}
    assert summary["cost_usd"]["per_request"] is None


def test_searches_are_counted_with_stage_latency_and_no_question_text(searcher, catalogue):
    client, recorder = ops(searcher, catalogue)
    secret = "fast water creatures near my house"
    for q in (secret, "strong fire creatures", "ghost creatures"):
        assert client.post("/search", json={"q": q}).status_code == 200
    summary = client.get("/metrics/summary").json()
    assert summary["requests"] == {"total": 3, "by_route": {"search": 3}}
    retrieval = summary["latency_ms"]["retrieval"]
    assert retrieval["count"] == 3 and 0 <= retrieval["p50"] <= retrieval["p95"]
    assert summary["latency_ms"]["total"]["count"] == 3
    assert summary["answers"]["total"] == 0, "no answer was asked for"
    # Only the length of the question is kept.
    assert secret not in repr(recorder.records())
    assert recorder.records()[0].query_length == len(secret)
    assert secret not in client.get("/metrics/summary").text


def test_facts_answers_without_a_model_are_not_fallbacks(searcher, catalogue):
    client, _ = ops(searcher, catalogue)
    client.post("/search", json={"q": "fastest water creature", "answer": True})
    answers_ = client.get("/metrics/summary").json()["answers"]
    assert answers_["by_source"] == {"facts": 1}
    assert answers_["model_asked"] == 0 and answers_["fallback_rate"] is None


def test_model_answers_count_tokens_grounding_and_fallbacks(searcher, catalogue):
    result = searcher.search("fastest water creature", 10)
    top = {c.name: c for c in catalogue}[result.hits[0].name]
    good = model({"answer": f"{top.name} is the fastest ({top.stats['speed']}).", "cited": [top.name]})
    writer = answers.SearchAnswerer(catalogue, model=good)
    client, _ = ops(searcher, catalogue, writer=writer)
    client.post("/search", json={"q": "fastest water creature", "answer": True})
    client.post("/search", json={"q": "fastest water creature", "answer": True})
    writer.model = model({"answer": f"{top.name} has speed 999.", "cited": [top.name]})
    client.post("/search", json={"q": "fastest water creature", "answer": True})
    s = client.get("/metrics/summary").json()
    assert s["answers"]["by_source"] == {"facts": 1, "model": 2}
    assert s["answers"]["by_status"] == {"ok": 2, "ungrounded": 1}
    assert s["answers"]["model_asked"] == 3 and s["answers"]["fallbacks"] == 1
    assert s["answers"]["fallback_rate"] == pytest.approx(1 / 3, abs=1e-4)
    assert s["answers"]["grounded_rate"] == pytest.approx(2 / 3, abs=1e-4)
    # Three model calls of 200 + 25 tokens: the ungrounded answer was not shown but was paid for.
    assert (s["tokens"]["input"], s["tokens"]["output"]) == (600, 75)
    assert s["tokens"]["per_request"] == pytest.approx(225.0)
    assert s["cost_usd"] == {"total": 0.0, "per_request": 0.0, "unpriced_requests": 0}
    assert s["models"] == [{"provider": "ollama", "model": "tiny", "calls": 3}]
    assert s["latency_ms"]["answer"]["count"] == 3
    assert s["errors"]["count"] == 0


def test_a_failed_model_call_is_an_error_and_a_fallback(searcher, catalogue):
    client, _ = ops(searcher, catalogue, m=model(status=503))
    body = client.post("/search", json={"q": "fastest water creature", "answer": True}).json()
    assert body["answer"]["source"] == "facts"
    s = client.get("/metrics/summary").json()
    assert s["errors"] == {"count": 1, "rate": 1.0, "by_kind": {"model_" + body["answer_status"]: 1}}
    assert s["answers"]["fallback_rate"] == 1.0


def test_streams_record_time_to_first_token_and_the_final_answer(searcher, catalogue):
    result = searcher.search("fast water creatures", 10)
    top = {c.name: c for c in catalogue}[result.hits[0].name]
    reply = {"answer": f"{top.name} is the fastest ({top.stats['speed']}).", "cited": [top.name]}
    client, _ = ops(searcher, catalogue, m=streaming_model(Upstream(reply)))
    with client.stream("POST", "/search/stream", json={"q": "fast water creatures"}) as res:
        got = events(res)
    assert got[-1][1]["answer_status"] == "ok"
    s = client.get("/metrics/summary").json()
    assert s["requests"]["by_route"] == {"stream": 1}
    assert s["latency_ms"]["first_token"]["count"] == 1
    assert s["latency_ms"]["first_token"]["p50"] <= s["latency_ms"]["total"]["p50"]
    assert s["answers"]["by_source"] == {"model": 1}
    assert (s["tokens"]["input"], s["tokens"]["output"]) == (210, 31)


def test_a_stream_lost_mid_answer_is_recorded_once_as_an_error(searcher, catalogue):
    result = searcher.search("fast water creatures", 10)
    top = result.hits[0].name
    m = streaming_model(Upstream({"answer": f"{top} is quick and agile.", "cited": [top]}, fail_after=2))
    client, _ = ops(searcher, catalogue, m=m)
    with client.stream("POST", "/search/stream", json={"q": "fast water creatures"}) as res:
        events(res)
    s = client.get("/metrics/summary").json()
    assert s["requests"]["total"] == 1
    assert s["errors"]["by_kind"] == {"model_unavailable": 1}
    assert s["answers"]["fallbacks"] == 1


def test_catalogue_searches_and_streams_are_counted_under_their_own_routes(searcher, catalogue):
    client, _ = ops(searcher, catalogue)
    cid = client.post("/catalogues", json={"name": "outdoor-gear", "content": GEAR}).json()["id"]
    client.post(f"/catalogues/{cid}/search", json={"q": "tents under 200", "answer": True})
    with client.stream("POST", f"/catalogues/{cid}/search/stream", json={"q": "tents under 200"}) as res:
        events(res)
    s = client.get("/metrics/summary").json()
    assert s["requests"]["by_route"] == {"catalogue_search": 1, "catalogue_stream": 1}
    assert s["answers"]["by_source"] == {"facts": 2}


def test_a_hosted_model_is_priced_from_the_table_and_an_unknown_one_is_not_guessed():
    priced = Record(route="search", at=0.0)
    text = answers.SearchAnswerText(
        text="x",
        cited=[],
        source="model",
        provider="anthropic",
        model="claude-haiku-5-5",
        input_tokens=1_000_000,
        output_tokens=0,
    )
    note_answer(priced, text, "ok", model=None)
    assert priced.cost_usd == pytest.approx(0.10)
    unknown = Record(route="search", at=0.0)
    note_answer(unknown, text.model_copy(update={"model": "someone-else-1"}), "ok", model=None)
    assert unknown.cost_usd is None
    recorder = MetricsRecorder()
    recorder.record(priced)
    recorder.record(unknown)
    cost = recorder.summary()["cost_usd"]
    assert cost == {"total": pytest.approx(0.10), "per_request": pytest.approx(0.10), "unpriced_requests": 1}


def test_a_request_that_raises_is_counted_as_an_error(searcher, catalogue, monkeypatch):
    client, _ = ops(searcher, catalogue)
    client = TestClient(client.app, raise_server_exceptions=False)

    def broken(*_args, **_kwargs):
        raise RuntimeError("index gone")

    monkeypatch.setattr(searcher, "search", broken)
    assert client.post("/search", json={"q": "ghost creatures"}).status_code == 500
    monkeypatch.undo()
    s = client.get("/metrics/summary").json()
    assert s["requests"]["by_route"] == {"search": 1}
    assert s["errors"] == {"count": 1, "rate": 1.0, "by_kind": {"internal": 1}}
