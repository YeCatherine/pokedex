"""Smart search: edited filters, type facets and answers grounded in the hits."""

from __future__ import annotations

import json
import re

import httpx
import pytest
from fastapi.testclient import TestClient

from pokedex_search import answer as answers
from pokedex_search import describe
from pokedex_search.app import create_app
from pokedex_search.gateway.openai_compat import OpenAICompatibleClient

QUERIES = describe.DATA.parents[1] / "evals" / "queries.jsonl"


def model(reply: dict | None = None, status: int = 200) -> describe.Answerer:
    """An OpenAI-compatible server that always gives this reply."""

    def handler(request: httpx.Request) -> httpx.Response:
        handler.seen = json.loads(request.content)
        if status != 200:
            return httpx.Response(status, json={"error": "down"})
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": json.dumps(reply)}}],
                "usage": {"prompt_tokens": 200, "completion_tokens": 25},
            },
        )

    client = OpenAICompatibleClient("http://llm.test/v1", transport=httpx.MockTransport(handler))
    m = describe.Answerer("ollama", "tiny", client, system=answers.SYSTEM, context_label="Facts")
    m.handler = handler
    return m


@pytest.fixture(scope="module")
def facts_only(catalogue):
    return answers.SearchAnswerer(catalogue)


def test_a_ranked_question_is_answered_with_the_catalogue_numbers(searcher, facts_only, catalogue):
    result = searcher.search("fastest water creature", 10)
    text, status = facts_only.answer("fastest water creature", result)
    assert status == "ok" and text.source == "facts"
    top = {c.name: c for c in catalogue}[result.hits[0].name]
    assert text.text.startswith(f"{top.name} has the highest speed among water types ({top.stats['speed']})")
    assert text.cited[0] == result.hits[0].name


def test_an_evolution_question_names_the_evolution(searcher, facts_only):
    result = searcher.search("what does ripplet evolve into", 10)
    text, _ = facts_only.answer("what does ripplet evolve into", result)
    assert text.text.startswith("ripplet evolves into ")
    assert text.cited == [h.name for h in result.hits[: len(text.cited)]]


def test_grounding_rejects_foreign_names_bad_citations_and_invented_numbers(catalogue):
    by = {c.name: c for c in catalogue}
    context = [by["fernlynx"], by["thornlynx"]]
    names = set(by)
    speed = by["fernlynx"].stats["speed"]
    ok = f"fernlynx is fastest ({speed})."
    assert answers.grounded(ok, ["fernlynx"], context, names, set())
    assert not answers.grounded(ok, ["ripplet"], context, names, set())  # not a hit
    assert not answers.grounded("fernlynx beats ripplet.", ["fernlynx"], context, names, set())
    assert answers.grounded("fernlynx beats ripplet.", ["fernlynx"], context, names, {"ripplet"})
    assert not answers.grounded(f"fernlynx is fastest ({speed + 1}).", ["fernlynx"], context, names, set())
    assert not answers.grounded(ok, [], context, names, set())


@pytest.mark.parametrize(
    ("claim", "valid"),
    [
        ("Reefray has 80 HP and 95 speed.", True),
        ("Reefray has 95 HP and 80 speed.", False),
        ("Reefray's HP is 95 and speed is 80.", False),
        ("Reefray has special attack: 61, special-defense (78).", True),
        ("Reefray has special attack 97.", False),
        ("Reefray has height 700 and weight 12.", False),
        ("Reefray has speed 75.", False),  # filter threshold, not its speed
        ("Reefray has speed 95 and ripplet has speed 94.", True),
        ("Reefray has speed 94 and ripplet has speed 95.", False),
        ("Reefray is the fastest (80).", False),
        ("Reefray and ripplet side by side: speed 95/94.", True),
        ("Reefray and ripplet side by side: speed 94/95.", False),
        ("Speed 95.", False),  # ambiguous subject
    ],
)
def test_stat_claims_belong_to_the_named_creature(catalogue, claim, valid):
    names = {"reefray", "ripplet"}
    context = [c for c in catalogue if c.name in names]
    assert answers.grounded(claim, sorted(names), context, names, set(), {"75"}) is valid


def test_swapped_stats_trigger_facts_fallback(searcher, catalogue):
    result = searcher.search("reefray", 10)
    m = model({"answer": "Reefray has 95 HP and 80 speed.", "cited": ["reefray"]})
    text, status = answers.SearchAnswerer(catalogue, model=m).answer("reefray", result)
    assert status == "ungrounded"
    assert text.source == "facts" and text.cited == ["reefray"]


def test_a_grounded_model_answer_is_used(searcher, catalogue):
    result = searcher.search("fast water creatures", 10)
    top = {c.name: c for c in catalogue}[result.hits[0].name]
    m = model({"answer": f"{top.name} is the fastest ({top.stats['speed']}).", "cited": [top.name]})
    text, status = answers.SearchAnswerer(catalogue, model=m).answer("fast water creatures", result)
    assert status == "ok" and text.source == "model"
    assert (text.input_tokens, text.output_tokens) == (200, 25)
    prompt = m.handler.seen["messages"][1]["content"]
    assert "Facts:" in prompt and f"speed {top.stats['speed']}" in prompt
    enum = m.handler.seen["response_format"]["json_schema"]["schema"]["properties"]["cited"]["items"]["enum"]
    assert enum == [h.name for h in result.hits[:5]]


def test_an_ungrounded_model_answer_falls_back_to_the_facts(searcher, catalogue):
    result = searcher.search("fast water creatures", 10)
    top = result.hits[0].name
    m = model({"answer": f"{top} has speed 999.", "cited": [top]})
    text, status = answers.SearchAnswerer(catalogue, model=m).answer("fast water creatures", result)
    assert status == "ungrounded" and text.source == "facts"


def test_a_model_outage_falls_back_to_the_facts(searcher, catalogue):
    result = searcher.search("fast water creatures", 10)
    text, status = answers.SearchAnswerer(catalogue, model=model(status=503)).answer("q", result)
    assert status != "ok" and text.source == "facts"


def test_a_threshold_question_shows_the_values_it_filtered_on(searcher, facts_only):
    result = searcher.search("fast water creatures", 10)
    assert result.parsed.min_stats == {"speed": 75}
    text, _ = facts_only.answer("fast water creatures", result)
    assert text.text.startswith("Creatures among water types, speed at least 75: ")
    assert re.search(r"\(water, speed \d+\)", text.text)


def test_no_hits_no_answer(searcher, facts_only):
    result = searcher.search("water", 10, refine={"min_stats": {"hp": 999}})
    assert result.hits == []
    assert facts_only.answer("water", result) == (None, "no-matches")


def test_facts_answers_are_grounded_on_every_eval_question(searcher, facts_only, catalogue):
    """The facts writer never says anything the hits do not support (142 questions)."""
    cases = [json.loads(line) for line in QUERIES.read_text().splitlines() if line.strip()]
    assert len(cases) == 142
    names = {c.name for c in catalogue}
    by = {c.name: c for c in catalogue}
    answered = first_is_top = 0
    for case in cases:
        result = searcher.search(case["q"], 10)
        text, status = facts_only.answer(case["q"], result)
        if text is None:
            continue
        answered += 1
        context = [by[h.name] for h in result.hits[:5]]
        asked, numbers = answers.question_terms(result.parsed)
        assert answers.grounded(text.text, text.cited, context, names, asked, numbers), (case["q"], text.text)
        first_is_top += text.cited[0] == result.hits[0].name
    assert answered >= 135
    assert first_is_top == answered


def test_an_edited_filter_replaces_what_the_question_said(searcher):
    plain = searcher.search("fastest water creature", 30)
    assert plain.parsed.types == ["water"] and plain.parsed.sort_by == "speed"
    edited = searcher.search("fastest water creature", 30, refine={"types": ["ember"]})
    assert edited.parsed.types == ["ember"] and edited.parsed.sort_by == "speed"
    assert edited.hits and all(h.name not in {x.name for x in plain.hits} for h in edited.hits)


def test_facets_count_each_type_with_the_other_filters_kept(searcher, catalogue):
    result = searcher.search("fast water creatures", 30)
    assert result.parsed.min_stats == {"speed": 75}
    fast = [c for c in catalogue if c.stats["speed"] >= 75]
    assert result.facets == {
        t: n for t in {t for c in fast for t in c.types} if (n := sum(t in c.types for c in fast))
    }
    assert result.facets["water"] == len(result.hits)
    everything = searcher.search("fastest water creature", 30)
    assert sum(everything.facets.values()) == sum(len(c.types) for c in catalogue)


def test_http_contract_for_smart_search(searcher, catalogue, spans):
    app = create_app(searcher=searcher, answerer=answers.SearchAnswerer(catalogue))
    client = TestClient(app)
    body = client.post("/search", json={"q": "fast water creatures", "k": 5}).json()
    assert body["answer"] is None and body["answer_status"] == "not-asked"
    assert body["facets"]["water"] >= 1
    body = client.post(
        "/search",
        json={
            "q": "fast water creatures",
            "k": 5,
            "answer": True,
            "filter": {"types": None, "sort_by": "attack"},
        },
    ).json()
    assert body["parsed"]["types"] == [] and body["parsed"]["sort_by"] == "attack"
    assert body["answer_status"] == "ok" and body["answer"]["source"] == "facts"
    assert re.match(
        r"^[a-z-]+ has the highest attack among speed at least 75 \(\d+\)", body["answer"]["text"]
    )
    assert client.post("/search", json={"q": "x", "filter": {"colour": "red"}}).status_code == 422
    server = [s for s in spans.get_finished_spans() if s.name == "search"][-1]
    assert server.attributes["search.refined"] is True
    assert server.attributes["search.answer_status"] == "ok"
