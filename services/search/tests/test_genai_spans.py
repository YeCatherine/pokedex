"""Every model call is one span that says what was called and whether its output was used.

The observability stack (deploy/observability) builds the dashboard from these
spans: requests and p50/p95 per provider from the span metrics, the fallback
rate from `pokedex.fallback`, the error rate from the span status. So each
model call has to carry the same contract, also when it fails:

- `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`
  (OpenTelemetry GenAI conventions), set before the call;
- `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens` when the model answered;
- `pokedex.fallback` (bool): true when a model was asked but its output was not
  served (the facts answer, the retrieval order or the rules were used instead);
- span status ERROR (and `error.type`) only when the call itself failed; an
  answer that fails the grounding check is a fallback, not an error.
"""

from __future__ import annotations

import httpx
import pytest
from opentelemetry.trace import StatusCode
from test_agent import fake_model, tool_call
from test_answer import model
from test_describe import fake_llm
from test_llm import Reverse
from test_stream import Upstream, streaming_model

from pokedex_search import answer as answers
from pokedex_search import describe
from pokedex_search.agent import Agent, ModelPlanner
from pokedex_search.agent.guard import Guard
from pokedex_search.gateway.decision import DecisionModel
from pokedex_search.gateway.openai_compat import OpenAICompatibleClient
from pokedex_search.gateway.telemetry import FALLBACK
from pokedex_search.search import Searcher

CONTRACT = {"gen_ai.operation.name", "gen_ai.provider.name", "gen_ai.request.model", FALLBACK}
USAGE = {"gen_ai.usage.input_tokens", "gen_ai.usage.output_tokens"}


def model_calls(spans):
    return [s for s in spans.get_finished_spans() if "gen_ai.provider.name" in s.attributes]


def only_call(spans):
    calls = model_calls(spans)
    assert len(calls) == 1, [s.name for s in calls]
    call = calls[0]
    missing = CONTRACT - set(call.attributes)
    assert not missing, f"{call.name} lacks {sorted(missing)}"
    assert isinstance(call.attributes[FALLBACK], bool)
    return call


def test_the_attribute_name_is_the_agreed_one():
    assert FALLBACK == "pokedex.fallback"


# --- the answer (Ask) ---------------------------------------------------------------------------


def test_a_served_model_answer_is_not_a_fallback(searcher, catalogue, spans):
    result = searcher.search("fast water creatures", 10)
    top = {c.name: c for c in catalogue}[result.hits[0].name]
    m = model({"answer": f"{top.name} is the fastest ({top.stats['speed']}).", "cited": [top.name]})
    _, status = answers.SearchAnswerer(catalogue, model=m).answer("fast water creatures", result)
    assert status == "ok"
    call = only_call(spans)
    assert set(call.attributes) >= USAGE
    assert call.attributes[FALLBACK] is False
    assert call.status.status_code != StatusCode.ERROR


def test_an_ungrounded_answer_is_a_fallback_but_not_an_error(searcher, catalogue, spans):
    result = searcher.search("fast water creatures", 10)
    top = result.hits[0].name
    m = model({"answer": f"{top} has speed 999.", "cited": [top]})
    _, status = answers.SearchAnswerer(catalogue, model=m).answer("fast water creatures", result)
    assert status == "ungrounded"
    call = only_call(spans)
    assert call.attributes[FALLBACK] is True
    # The tokens were spent, so they are recorded.
    assert call.attributes["gen_ai.usage.input_tokens"] == 200
    assert call.status.status_code != StatusCode.ERROR


def test_a_model_outage_is_a_fallback_and_an_error(searcher, catalogue, spans):
    result = searcher.search("fast water creatures", 10)
    _, status = answers.SearchAnswerer(catalogue, model=model(status=503)).answer("q", result)
    assert status != "ok"
    call = only_call(spans)
    assert call.attributes[FALLBACK] is True
    assert call.attributes["error.type"] == status
    assert call.status.status_code == StatusCode.ERROR


def test_a_streamed_answer_cut_off_midway_is_a_fallback_and_an_error(searcher, catalogue, spans):
    result = searcher.search("fast water creatures", 10)
    top = result.hits[0].name
    m = streaming_model(Upstream({"answer": f"{top} is quick and agile.", "cited": [top]}, fail_after=2))
    finals = [e for e in answers.SearchAnswerer(catalogue, model=m).stream("q", result) if e[0] == "final"]
    assert finals[0][1]["answer_status"] == "unavailable"
    call = only_call(spans)
    assert call.attributes[FALLBACK] is True
    assert call.status.status_code == StatusCode.ERROR


def test_a_streamed_grounded_answer_is_not_a_fallback(searcher, catalogue, spans):
    result = searcher.search("fast water creatures", 10)
    top = {c.name: c for c in catalogue}[result.hits[0].name]
    reply = {"answer": f"{top.name} is the fastest ({top.stats['speed']}).", "cited": [top.name]}
    finals = [
        e
        for e in answers.SearchAnswerer(catalogue, model=streaming_model(Upstream(reply))).stream("q", result)
        if e[0] == "final"
    ]
    assert finals[0][1]["answer_status"] == "ok"
    call = only_call(spans)
    assert call.attributes[FALLBACK] is False
    assert call.attributes["gen_ai.usage.output_tokens"] == 31


# --- the re-ranker ------------------------------------------------------------------------------


@pytest.mark.parametrize(("fail", "fallback"), [(None, False), ("timeout", True)])
def test_the_reranker_records_whether_the_retrieval_order_was_kept(catalogue, spans, fail, fallback):
    routed = Searcher(catalogue, router=DecisionModel(catalogue), reranker=Reverse(fail=fail))
    routed.search("an attack that leaves the target burned", 8)
    call = only_call(spans)
    assert call.name == "gateway.rerank"
    assert call.attributes[FALLBACK] is fallback
    assert (call.status.status_code == StatusCode.ERROR) is fallback


# --- describe -----------------------------------------------------------------------------------


@pytest.fixture(scope="module")
def index():
    return describe.load()


def test_a_grounded_description_answer_is_not_a_fallback(index, spans):
    d = describe.Describer(*index, answerer=fake_llm("That is fernlynx.", ["fernlynx"]))
    assert d.describe("small green cat with leaf ears").answer_status == "ok"
    call = only_call(spans)
    assert call.attributes[FALLBACK] is False


def test_an_ungrounded_description_answer_is_a_fallback_to_the_hits(index, spans):
    d = describe.Describer(*index, answerer=fake_llm("That is a dragon.", ["dragonx"]))
    assert d.describe("small green cat with leaf ears").answer_status == "ungrounded"
    call = only_call(spans)
    assert call.attributes[FALLBACK] is True
    assert call.status.status_code != StatusCode.ERROR


def test_a_malformed_description_answer_is_a_fallback_and_an_error(index, spans):
    def broken(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": [{"message": {"content": "not json"}}]})

    client = OpenAICompatibleClient("http://llm.test/v1", transport=httpx.MockTransport(broken))
    d = describe.Describer(*index, answerer=describe.Answerer("ollama", "tiny", client))
    assert d.describe("blue fish").answer_status == "malformed"
    call = only_call(spans)
    assert call.attributes[FALLBACK] is True
    assert call.attributes["error.type"] == "malformed"
    assert call.status.status_code == StatusCode.ERROR


# --- the agent ----------------------------------------------------------------------------------


def test_an_agent_turn_that_fails_is_a_fallback_and_the_run_says_the_rules_took_over(
    catalogue, searcher, spans
):
    client = OpenAICompatibleClient(
        "http://llm.test/v1", transport=httpx.MockTransport(lambda r: httpx.Response(503, json={}))
    )
    agent = Agent(
        catalogue, searcher, guard=Guard(catalogue), model=ModelPlanner("ollama", "qwen3:1.7b", client)
    )
    list(agent.run("what does ripplet evolve into"))
    call = only_call(spans)
    assert call.name == "chat qwen3:1.7b"
    assert call.attributes[FALLBACK] is True
    assert call.status.status_code == StatusCode.ERROR
    root = next(s for s in spans.get_finished_spans() if s.name.startswith("invoke_agent"))
    assert root.attributes[FALLBACK] is True


def test_an_agent_answer_the_model_wrote_is_not_a_fallback(catalogue, searcher, spans):
    planner = fake_model(
        [
            {"content": "", "tool_calls": [tool_call("evolution", {"name": "ripplet"})]},
            {"content": "Ripplet evolves into tidewhisk, then reefray."},
        ]
    )
    agent = Agent(catalogue, searcher, guard=Guard(catalogue), model=planner)
    out = [e for e in agent.run("what does ripplet evolve into") if e[0] == "final"][0][1]
    assert out["answer_status"] == "ok", out
    calls = model_calls(spans)
    assert calls and all(c.attributes[FALLBACK] is False for c in calls)
    root = next(s for s in spans.get_finished_spans() if s.name.startswith("invoke_agent"))
    assert root.attributes[FALLBACK] is False
