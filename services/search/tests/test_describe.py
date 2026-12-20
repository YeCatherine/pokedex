"""Describe it on the server: retrieval, grounded answers, the HTTP contract and its trace."""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from pokedex_search import describe
from pokedex_search.app import create_app
from pokedex_search.gateway.openai_compat import OpenAICompatibleClient

EVALS = describe.DATA.parents[1] / "evals" / "visual_queries.jsonl"


@pytest.fixture(scope="module")
def index():
    return describe.load()


@pytest.fixture(scope="module")
def describer(index):
    return describe.Describer(*index)


def fake_llm(answer: str, cited: list[str], tokens=(120, 30)) -> describe.Answerer:
    """An OpenAI-compatible server that always answers with this JSON."""

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        handler.seen = body
        content = json.dumps({"answer": answer, "cited": cited})
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": content}}],
                "usage": {"prompt_tokens": tokens[0], "completion_tokens": tokens[1]},
            },
        )

    client = OpenAICompatibleClient("http://llm.test/v1", transport=httpx.MockTransport(handler))
    answerer = describe.Answerer("ollama", "tiny", client)
    answerer.handler = handler
    return answerer


def test_descriptions_use_the_same_wording_as_the_web_app(index):
    # tests/data/describe-golden.json is describeEntry() from @pokedex/core over the same index.
    golden = json.loads((Path(__file__).parent / "data" / "describe-golden.json").read_text())
    assert [e.describe() for e in index[1]] == golden


def test_retrieval_finds_the_described_creature(describer):
    cases = [json.loads(line) for line in EVALS.read_text().splitlines() if line.strip()]
    top1 = sum(describer.retrieve(c["q"], 5)[0].name == c["expected"] for c in cases)
    top5 = sum(c["expected"] in [h.name for h in describer.retrieve(c["q"], 5)] for c in cases)
    # Measured on the 135 fixture queries; see evals/results/describe-rag.md.
    assert len(cases) == 135
    assert top5 / len(cases) >= 0.95
    assert top1 / len(cases) >= 0.80


EVERYDAY = describe.DATA.parents[1] / "evals" / "visual_everyday.jsonl"
REAL = describe.DATA.parents[1] / "evals" / "visual_real.jsonl"
REAL_INDEX = describe.DATA.parents[3] / "packages" / "pokedex" / "public" / "visual-index.json"


def test_real_catalogue_types_are_searched():
    # The committed real index (1025 species, structured fields and types).
    # Before types were searched: 20 of 26 at recall@5.
    real = describe.Describer(*describe.load(REAL_INDEX))
    top = [h.name for h in real.retrieve("lightning mouse-like creature", 5)]
    assert {"pikachu", "pichu", "pawmi"} & set(top[:2])
    cases = [json.loads(line) for line in REAL.read_text().splitlines() if line.strip()]
    found = sum(any(h.name in c["accept"] for h in real.retrieve(c["q"], 5)) for c in cases)
    assert len(cases) == 26
    assert found >= 24


def test_everyday_comparisons_find_the_creature(describer):
    # Questions phrased the way people ask ("lightning mouse-like creature"),
    # written by hand. Before "like" and "x-like" were dropped from the terms,
    # the comparison word matched every "-like" description: 16 of 18 top-1.
    cases = [json.loads(line) for line in EVERYDAY.read_text().splitlines() if line.strip()]
    assert len(cases) == 18
    assert describer.retrieve("lightning mouse-like creature", 3)[0].name == "sparkit"
    top1 = sum(describer.retrieve(c["q"], 5)[0].name == c["expected"] for c in cases)
    assert top1 == len(cases)


def test_a_grounded_answer_is_returned_with_its_citations(index):
    d = describe.Describer(*index, answerer=fake_llm("That is fernlynx, a small leaf cat.", ["fernlynx"]))
    result = d.describe("small green cat with leaf ears")
    assert result.answer_status == "ok"
    assert result.answer.cited == ["fernlynx"]
    assert (result.answer.input_tokens, result.answer.output_tokens) == (120, 30)
    sent = d.answerer.handler.seen
    names = sent["response_format"]["json_schema"]["schema"]["properties"]["cited"]["items"]["enum"]
    assert names == [h.name for h in result.hits[:5]]  # the model may only cite what it was shown


@pytest.mark.parametrize(
    ("answer", "cited"),
    [
        ("That is ripplet.", ["ripplet"]),  # cites a creature that was not retrieved
        ("That is fernlynx, or maybe ripplet.", ["fernlynx"]),  # names an uncited, unretrieved one
        ("Something green.", []),  # cites nothing
    ],
)
def test_an_ungrounded_answer_is_dropped_and_the_hits_stay(index, answer, cited):
    d = describe.Describer(*index, answerer=fake_llm(answer, cited))
    result = d.describe("small green cat with leaf ears")
    assert result.answer is None
    assert result.answer_status == "ungrounded"
    assert result.hits[0].name == "fernlynx"


def test_a_malformed_or_missing_model_degrades_to_hits_only(index):
    def broken(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": [{"message": {"content": "not json"}}]})

    client = OpenAICompatibleClient("http://llm.test/v1", transport=httpx.MockTransport(broken))
    d = describe.Describer(*index, answerer=describe.Answerer("ollama", "tiny", client))
    assert d.describe("blue fish").answer_status == "malformed"
    assert describe.Describer(*index).describe("blue fish").answer_status == "off"


def test_http_contract_and_one_trace(index, spans):
    d = describe.Describer(*index, answerer=fake_llm("That is fernlynx.", ["fernlynx"]))
    client = TestClient(create_app(describer=d))
    parent = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"
    res = client.post(
        "/describe", json={"q": "small green cat with leaf ears"}, headers={"traceparent": parent}
    )
    assert res.status_code == 200
    body = res.json()
    assert body["answer"]["cited"] == ["fernlynx"]
    assert body["trace_id"] == "0af7651916cd43dd8448eb211c80319c"
    names = {s.name: s for s in spans.get_finished_spans()}
    assert {"describe", "describe.retrieve", "describe.generate"} <= set(names)
    gen = names["describe.generate"].attributes
    assert gen["gen_ai.usage.input_tokens"] == 120 and gen["describe.answer_status"] == "ok"
    # Privacy: no span carries the question text.
    for span in spans.get_finished_spans():
        assert all("leaf ears" not in str(v) for v in span.attributes.values())
    assert client.post("/describe", json={"q": ""}).status_code == 422
