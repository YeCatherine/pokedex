from fastapi.testclient import TestClient

from pokedex_search.app import create_app

TRACE = "4bf92f3577b34da6a3ce929d0e0e4736"
PARENT = "00f067aa0ba902b7"


def client(searcher):
    return TestClient(create_app(searcher))


def test_health_reports_the_index(searcher):
    body = client(searcher).get("/health").json()
    assert body == {"status": "ok", "documents": 30, "embedder": "hashing-trigram-512"}


def test_search_returns_hits_with_the_parsed_filter(searcher):
    res = client(searcher).post("/search", json={"q": "strong fire creatures", "k": 3})
    assert res.status_code == 200
    body = res.json()
    assert body["parsed"]["types"] == ["ember"]
    assert len(body["hits"]) <= 3 and body["hits"][0]["why"]


def test_rejects_empty_and_oversized_requests(searcher):
    c = client(searcher)
    assert c.post("/search", json={"q": ""}).status_code == 422
    assert c.post("/search", json={"q": "x" * 201}).status_code == 422
    assert c.post("/search", json={"q": "x", "k": 31}).status_code == 422


def test_joins_the_callers_trace(searcher, spans):
    res = client(searcher).post(
        "/search", json={"q": "ghost creatures"}, headers={"traceparent": f"00-{TRACE}-{PARENT}-01"}
    )
    assert res.json()["trace_id"] == TRACE
    finished = spans.get_finished_spans()
    by_name = {s.name: s for s in finished}
    assert {"search", "search.parse", "search.filter", "search.fuse"} <= set(by_name)
    assert all(format(s.context.trace_id, "032x") == TRACE for s in finished)
    assert format(by_name["search"].parent.span_id, "016x") == PARENT
    assert by_name["search.parse"].parent.span_id == by_name["search"].context.span_id


def test_starts_a_new_trace_without_a_caller(searcher, spans):
    trace_id = client(searcher).post("/search", json={"q": "ghost creatures"}).json()["trace_id"]
    assert len(trace_id) == 32 and trace_id != TRACE
