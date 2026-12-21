"""Bring your own catalogue: upload, mapping, row errors, filters, grounded and streamed answers."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_stream import Upstream, events, streaming_model

from pokedex_search import describe
from pokedex_search.app import create_app
from pokedex_search.catalogues import answer as catalogue_answers
from pokedex_search.catalogues.answer import CatalogueAnswerer
from pokedex_search.catalogues.load import MAX_BYTES, MAX_ROWS, CatalogueFileError, read_records
from pokedex_search.catalogues.mapping import ColumnMapping, infer_mapping
from pokedex_search.catalogues.store import CatalogueStore

SAMPLES = Path(__file__).resolve().parents[1] / "data" / "samples"
GEAR = (SAMPLES / "outdoor-gear.csv").read_text()
BROKEN = (SAMPLES / "outdoor-gear-with-errors.csv").read_text()
TRACE = "4bf92f3577b34da6a3ce929d0e0e4736"
PARENT = "00f067aa0ba902b7"


@pytest.fixture(scope="module")
def gear():
    return CatalogueStore().add("outdoor-gear", GEAR)


@pytest.fixture
def client(searcher):
    return TestClient(create_app(searcher, catalogues=CatalogueStore()))


def upload(client, content=GEAR, **extra):
    return client.post("/catalogues", json={"name": "outdoor-gear", "content": content, **extra})


def test_the_mapping_is_inferred_from_names_and_values(gear):
    assert gear.mapping == ColumnMapping(
        id="sku",
        name="name",
        text=["description"],
        numeric=["price_eur", "weight_kg", "rating", "capacity_l"],
        categorical=["category", "brand", "season", "waterproof"],
    )
    assert gear.inferred and gear.rows == 60 and len(gear.index.items) == 60 and gear.errors == []


def test_bad_rows_are_reported_one_by_one_and_the_good_rows_kept():
    held = CatalogueStore().add("broken", BROKEN)
    assert held.mapping.id == "sku" and "weight_kg" in held.mapping.numeric
    got = [(e.row, e.column, e.action) for e in held.errors]
    assert got == [(2, "name", "skipped"), (3, "weight_kg", "kept"), (4, "sku", "skipped")]
    assert "'about 0.1' is not a number" in held.errors[1].message
    assert "Duplicate id 'GX-1': row 1 has it already" in held.errors[2].message
    assert [i.name for i in held.index.items] == ["Ridge Lantern", "Trail Mug", "Camp Chair", "Map Case"]
    assert held.index.by_id["GX-3"].numbers["weight_kg"] is None


def test_json_gives_the_same_catalogue_as_csv(gear):
    rows = [dict(zip(gear.columns, line, strict=True)) for line in _csv_rows(GEAR)]
    for row in rows:
        row["price_eur"] = float(row["price_eur"])
    held = CatalogueStore().add("outdoor-gear", json.dumps({"items": rows}))
    assert held.mapping == gear.mapping
    assert [h.name for h in held.index.search("cheapest sleeping bag", 3).hits] == [
        h.name for h in gear.index.search("cheapest sleeping bag", 3).hits
    ]


def _csv_rows(text):
    import csv
    import io

    return list(csv.reader(io.StringIO(text)))[1:]


@pytest.mark.parametrize(
    ("content", "code"),
    [
        ("", "empty"),
        ("name,price\n", "no_rows"),
        ("[1, 2", "not_json"),
        ('{"a": [1], "b": [2]}', "not_a_list"),
        ("a,a\n1,2\n", "bad_header"),
        ("price,weight\n1,2\n3,4\n", "no_name_column"),
    ],
)
def test_unusable_files_are_refused_with_a_reason(content, code):
    with pytest.raises(CatalogueFileError) as e:
        CatalogueStore().add("x", content)
    assert e.value.code == code and e.value.status == 422


def test_the_limits_hold():
    with pytest.raises(CatalogueFileError) as e:
        read_records("name\n" + "x" * MAX_BYTES)
    assert (e.value.code, e.value.status) == ("too_large", 413)
    with pytest.raises(CatalogueFileError) as e:
        read_records("name\n" + "".join(f"n{i}\n" for i in range(MAX_ROWS + 1)))
    assert e.value.code == "too_many_rows"


def test_an_explicit_mapping_overrides_the_inferred_one():
    mapping = ColumnMapping(id="sku", name="name", text=["description", "brand"], numeric=["price_eur"])
    held = CatalogueStore().add("gear", GEAR, mapping=mapping)
    assert not held.inferred and held.mapping == mapping
    # Brand is text now: "Ghyll" ranks Ghyll items but no longer filters.
    assert held.index.search("Ghyll backpacks", 5).parsed.categories == {}
    with pytest.raises(CatalogueFileError) as e:
        CatalogueStore().add("gear", GEAR, mapping=ColumnMapping(name="title"))
    assert e.value.code == "bad_mapping"


@pytest.mark.parametrize(
    ("q", "categories", "ranges", "sort"),
    [
        ("tents under 200", {"category": ["tent"]}, {"price_eur": (None, 200)}, None),
        (
            "sleeping mats lighter than 0.5 kg",
            {"category": ["sleeping mat"]},
            {"weight_kg": (None, 0.5)},
            None,
        ),
        ("backpacks between 50 and 100 litres", {"category": ["backpack"]}, {"capacity_l": (50, 100)}, None),
        ("boots over €300", {"category": ["boots"]}, {"price_eur": (300, None)}, None),
        ("waterproof jackets", {"category": ["jacket"], "waterproof": ["yes"]}, {}, None),
        ("jackets that are not waterproof", {"category": ["jacket"], "waterproof": ["no"]}, {}, None),
        ("cheapest sleeping bag", {"category": ["sleeping bag"]}, {}, ("price_eur", False)),
        ("highest rated boots", {"category": ["boots"]}, {}, ("rating", True)),
        ("4 stars or more headlamps", {"category": ["headlamp"]}, {"rating": (4, None)}, None),
        # A category word after "in", "for"... is context, not what is wanted.
        ("a lamp to hang inside the tent", {}, {}, None),
    ],
)
def test_questions_become_filters_the_columns_allow(gear, q, categories, ranges, sort):
    p = gear.index.parser.parse(q)
    assert p.categories == categories
    assert {c: (r.min, r.max) for c, r in p.ranges.items()} == ranges
    assert ((p.sort_by, p.descending) if p.sort_by else None) == sort


def test_every_hit_satisfies_the_filter_and_sorts_by_the_row_values(gear):
    hits = gear.index.search("backpacks under 150", 30).hits
    assert hits and all(h.fields["category"] == "backpack" and h.fields["price_eur"] <= 150 for h in hits)
    hits = gear.index.search("lightest tent", 30).hits
    weights = [h.fields["weight_kg"] for h in hits]
    assert weights == sorted(weights) and hits[0].name == "Bracken Bivvy Shell"


def test_the_facts_answer_uses_only_numbers_from_the_rows(gear):
    q = "cheapest sleeping bag"
    answer, status = CatalogueAnswerer(gear.index).answer(q, gear.index.search(q, 10))
    assert status == "ok" and answer.source == "facts"
    assert answer.text == (
        "Bracken Liner Silk has the lowest price_eur among category sleeping bag (45), "
        "then Lowmoss Cosy Rectangle (59) and Tarnfell Synth 5 (129)."
    )


def _check(gear, q, text, cited):
    writer = CatalogueAnswerer(gear.index)
    result = gear.index.search(q, 10)
    top = [gear.index.by_id[h.id] for h in result.hits[:5]]
    return writer._checked(result, top, text, cited)[1]


def test_the_grounding_check_rejects_invented_numbers_citations_and_items(gear):
    q = "cheapest sleeping bag"
    assert _check(gear, q, "Bracken Liner Silk is the cheapest at 45 euros.", ["Bracken Liner Silk"])
    assert not _check(gear, q, "Bracken Liner Silk is the cheapest at 39 euros.", ["Bracken Liner Silk"])
    # A real item, but not one of the hits.
    assert not _check(gear, q, "Corrie Stormdome 2 is cheapest.", ["Corrie Stormdome 2"])
    # Names another item without citing it.
    assert not _check(gear, q, "Bracken Liner Silk (45) beats Corrie Polar -25.", ["Bracken Liner Silk"])
    # Numbers from the question may be repeated.
    assert _check(gear, "tents under 200", "Tarnfell Hollow 1 is under 200.", ["Tarnfell Hollow 1"])


def test_upload_then_get_then_search_over_http(client):
    res = upload(client)
    assert res.status_code == 201
    body = res.json()
    assert body["id"].startswith("c") and body["items"] == 60 and body["error_count"] == 0
    assert body["mapping"]["name"] == "name" and body["limits"]["max_bytes"] == MAX_BYTES
    assert upload(client).json()["id"] == body["id"], "the same file is stored once"
    assert client.get(f"/catalogues/{body['id']}").json()["rows"] == 60
    found = client.post(
        f"/catalogues/{body['id']}/search", json={"q": "tents under 200", "answer": True}
    ).json()
    assert found["parsed"]["ranges"] == {"price_eur": {"min": None, "max": 200.0}}
    assert found["answer_status"] == "ok" and found["answer"]["source"] == "facts"
    assert set(found["answer"]["cited"]) <= {h["name"] for h in found["hits"]}
    assert found["facets"]["category"]["tent"] == 4


def test_http_errors_say_what_went_wrong(client):
    res = upload(client, content=BROKEN)
    assert res.status_code == 201 and res.json()["error_count"] == 3 and res.json()["skipped_rows"] == 2
    assert upload(client, content="price\n1\n2\n").json()["code"] == "no_name_column"
    big = upload(client, content="name\n" + "x" * MAX_BYTES)
    assert big.status_code == 413 and big.json()["code"] == "too_large"
    assert client.get("/catalogues/cnope").status_code == 404
    assert client.post("/catalogues/cnope/search", json={"q": "x"}).json()["code"] == "not_found"
    assert upload(client, mapping={"name": "nope"}).status_code == 422
    assert client.post("/catalogues", json={"name": "", "content": "a"}).status_code == 422


def test_an_upload_over_the_request_limit_is_refused_before_reading(client):
    res = client.post(
        "/catalogues",
        content=b"{" + b" " * (2 * MAX_BYTES + 70_000) + b"}",
        headers={"content-type": "application/json"},
    )
    assert res.status_code == 413 and res.json()["code"] == "too_large"


def test_catalogue_search_joins_the_callers_trace(client, spans):
    cid = upload(client).json()["id"]
    res = client.post(
        f"/catalogues/{cid}/search", json={"q": "tents"}, headers={"traceparent": f"00-{TRACE}-{PARENT}-01"}
    )
    assert res.json()["trace_id"] == TRACE
    names = {s.name for s in spans.get_finished_spans()}
    assert {"catalogue.search", "catalogue.parse", "catalogue.filter", "catalogue.fuse"} <= names


def _model(reply):
    m = streaming_model(Upstream(reply))
    return describe.Answerer(
        "ollama", "tiny", m.client, system=catalogue_answers.SYSTEM, context_label="Items"
    ), m


def test_the_stream_sends_hits_then_the_draft_then_the_checked_answer(searcher):
    model, fake = _model(
        {"answer": "Bracken Liner Silk is the cheapest (45).", "cited": ["Bracken Liner Silk"]}
    )
    client = TestClient(create_app(searcher, catalogues=CatalogueStore(), catalogue_model=model))
    cid = upload(client).json()["id"]
    with client.stream(
        "POST", f"/catalogues/{cid}/search/stream", json={"q": "cheapest sleeping bag"}
    ) as res:
        assert res.headers["content-type"].startswith("text/event-stream")
        got = events(res)
    kinds = [k for k, _ in got]
    assert kinds[0] == "hits" and kinds[-1] == "final" and kinds.count("delta") >= 3
    assert got[0][1]["hits"][0]["name"] == "Bracken Liner Silk" and got[0][1]["answer_status"] == "pending"
    final = got[-1][1]
    assert final["answer_status"] == "ok" and final["answer"]["source"] == "model"
    # The model read the rows as facts, and only the hits could be cited.
    sent = fake.handler.seen
    assert "Items:" in sent["messages"][1]["content"] and "price_eur 45" in sent["messages"][1]["content"]
    enum = sent["response_format"]["json_schema"]["schema"]["properties"]["cited"]["items"]["enum"]
    assert enum[0] == "Bracken Liner Silk" and len(enum) == 5


def test_an_ungrounded_model_answer_is_replaced_by_the_rows(searcher):
    model, _ = _model({"answer": "Bracken Liner Silk costs 9 euros.", "cited": ["Bracken Liner Silk"]})
    client = TestClient(create_app(searcher, catalogues=CatalogueStore(), catalogue_model=model))
    cid = upload(client).json()["id"]
    with client.stream(
        "POST", f"/catalogues/{cid}/search/stream", json={"q": "cheapest sleeping bag"}
    ) as res:
        got = events(res)
    final = got[-1][1]
    assert final["answer_status"] == "ungrounded" and final["answer"]["source"] == "facts"
    assert " 9 " not in final["answer"]["text"]


def test_the_least_recently_used_catalogue_goes_first():
    store = CatalogueStore(capacity=2)
    a = store.add("a", "name\nx\n")
    b = store.add("b", "name\ny\n")
    store.get(a.id)
    store.add("c", "name\nz\n")
    assert store.get(a.id) and store.get(b.id) is None


def test_inference_needs_only_the_values():
    columns = ["Title", "Cost", "Kind"]
    records = [{"Title": f"Thing {i}", "Cost": str(i), "Kind": "a" if i % 2 else "b"} for i in range(10)]
    m = infer_mapping(columns, records)
    assert (m.id, m.name, m.numeric, m.categorical) == (None, "Title", ["Cost"], ["Kind"])


def test_a_catalogue_belongs_to_the_client_that_uploaded_it(client):
    alice = {"x-catalogue-owner": "alice"}
    cid = client.post("/catalogues", json={"name": "g", "content": GEAR}, headers=alice).json()["id"]
    assert client.get(f"/catalogues/{cid}", headers=alice).status_code == 200
    assert client.get(f"/catalogues/{cid}", headers={"x-catalogue-owner": "bob"}).status_code == 404
    assert client.get(f"/catalogues/{cid}").status_code == 404
    other = {"x-catalogue-owner": "bob"}
    assert client.post(f"/catalogues/{cid}/search", json={"q": "tent"}, headers=other).status_code == 404
    with client.stream("POST", f"/catalogues/{cid}/search/stream", json={"q": "tent"}, headers=other) as res:
        assert res.status_code == 404
