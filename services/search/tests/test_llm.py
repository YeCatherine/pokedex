"""Decision model, re-rankers (hosted and local) and their place in a search, without any live model."""

from __future__ import annotations

import json

import anthropic
import httpx
import httpx2
import pytest

from pokedex_search.evals import load_cases
from pokedex_search.gateway.decision import KIND_TO_INTENT, DecisionModel
from pokedex_search.gateway.openai_compat import OpenAICompatibleClient, ProviderError
from pokedex_search.gateway.prices import cost_usd
from pokedex_search.gateway.providers import reranker_from_spec
from pokedex_search.gateway.rerank import (
    Candidate,
    ClaudeReranker,
    OpenAICompatibleReranker,
    RerankResult,
    keep_known,
)
from pokedex_search.search import Searcher

CANDIDATES = [
    Candidate("ripplet", "water"),
    Candidate("shadewisp", "ghost"),
    Candidate("owlumen", "night bird"),
]
NAMES = [c.name for c in CANDIDATES]


@pytest.fixture(scope="module")
def decision(catalogue):
    return DecisionModel(catalogue)


# Decision model ----------------------------------------------------------


def test_decision_model_is_trained_on_questions_the_evals_never_ask(decision):
    trained = {q.lower() for q, _ in decision.examples}
    assert [c.q for c in load_cases() if c.q.lower() in trained] == []


def test_decision_model_routes_eval_questions_to_the_right_intent(decision):
    cases = load_cases()
    right = sum(decision.decide(c.q).intent == KIND_TO_INTENT[c.kind] for c in cases)
    # Measured 138/142 (0.972); the floor leaves room for small template changes.
    assert right / len(cases) >= 0.95


@pytest.mark.parametrize(
    ("question", "intent", "llm"),
    [
        ("ripplet", "lookup", False),
        ("fast water creatures", "filter", False),
        ("what does fernlynx evolve into", "evolution", False),
        ("an attack that leaves the target burned", "describe", True),
    ],
)
def test_only_describe_questions_need_the_llm(decision, question, intent, llm):
    d = decision.decide(question)
    assert (d.intent, d.needs_llm) == (intent, llm)
    assert 0 < d.confidence <= 1


# Re-rankers ---------------------------------------------------------------


def test_keeps_only_known_names_once_and_appends_the_ones_left_out():
    answer = json.dumps({"ranking": ["owlumen", "pikachu", "owlumen", "ripplet"]})
    assert keep_known(answer, NAMES) == ["owlumen", "ripplet", "shadewisp"]
    with pytest.raises(ProviderError) as e:
        keep_known("sure! here you go", NAMES)
    assert e.value.kind == "malformed"


def test_local_reranker_asks_for_a_schema_limited_to_the_candidates():
    seen: list[dict] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        content = json.dumps({"ranking": ["shadewisp", "owlumen", "ripplet"]})
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"role": "assistant", "content": content}}],
                "usage": {"prompt_tokens": 84, "completion_tokens": 28},
            },
        )

    client = OpenAICompatibleClient("http://ollama.test/v1", transport=httpx.MockTransport(answer))
    result = OpenAICompatibleReranker("ollama", "qwen3:1.7b", client).rerank("hides in the dark", CANDIDATES)
    assert result.order == ["shadewisp", "owlumen", "ripplet"]
    assert (result.input_tokens, result.output_tokens, result.cost_usd) == (84, 28, 0.0)
    body = seen[0]
    assert body["temperature"] == 0 and body["reasoning_effort"] == "none"
    schema = body["response_format"]["json_schema"]["schema"]
    assert schema["properties"]["ranking"]["items"]["enum"] == NAMES
    assert "3. owlumen: night bird" in body["messages"][1]["content"]


def claude(handler) -> tuple[ClaudeReranker, list[httpx2.Request]]:
    seen: list[httpx2.Request] = []

    def record(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return handler(request)

    client = anthropic.Anthropic(
        api_key="test-key", max_retries=0, http_client=httpx2.Client(transport=httpx2.MockTransport(record))
    )
    return ClaudeReranker(client), seen


def api_error(kind: str) -> dict:
    return {"type": "error", "error": {"type": kind, "message": kind}}


def message(model: str = "claude-opus-5-5", stop_reason: str = "end_turn", text: str | None = None) -> dict:
    content = [] if text is None else [{"type": "text", "text": text}]
    return {
        "id": "msg_test",
        "type": "message",
        "role": "assistant",
        "model": model,
        "content": content,
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": {"input_tokens": 1200, "output_tokens": 30},
    }


def test_claude_reranker_uses_structured_output_low_effort_and_server_fallback():
    ranking = json.dumps({"ranking": ["owlumen", "shadewisp", "ripplet"]})
    reranker, seen = claude(lambda r: httpx2.Response(200, json=message(text=ranking)))
    result = reranker.rerank("glows at night", CANDIDATES)
    assert result.order == ["owlumen", "shadewisp", "ripplet"]
    # $4 / $20 per million tokens: 1200 in, 30 out.
    assert result.cost_usd == pytest.approx(0.0054)
    body = json.loads(seen[0].content)
    assert body["model"] == "claude-opus-5-5"
    assert body["fallbacks"] == "default"
    assert "server-side-fallback-2026-07-01" in seen[0].headers["anthropic-beta"]
    assert body["output_config"]["effort"] == "low"
    assert body["output_config"]["format"]["schema"]["properties"]["ranking"]["items"]["enum"] == NAMES
    assert "thinking" not in body


def test_claude_cost_follows_the_model_that_answered():
    ranking = json.dumps({"ranking": NAMES})
    reranker, _ = claude(lambda r: httpx2.Response(200, json=message(model="claude-opus-4-8", text=ranking)))
    result = reranker.rerank("glows at night", CANDIDATES)
    assert (result.model, result.cost_usd) == ("claude-opus-4-8", cost_usd("claude-opus-4-8", 1200, 30))


@pytest.mark.parametrize(
    ("handler", "kind"),
    [
        (lambda r: httpx2.Response(200, json=message(stop_reason="refusal")), "refused"),
        (lambda r: httpx2.Response(429, json=api_error("rate_limit_error")), "rate_limited"),
        (lambda r: httpx2.Response(529, json=api_error("overloaded_error")), "unavailable"),
        (lambda r: httpx2.Response(200, json=message(text="no json here")), "malformed"),
    ],
)
def test_claude_failures_have_a_stable_kind(handler, kind):
    reranker, _ = claude(handler)
    with pytest.raises(ProviderError) as e:
        reranker.rerank("glows at night", CANDIDATES)
    assert e.value.kind == kind


def test_prices_are_never_guessed():
    assert cost_usd("claude-opus-5-5", 1_000_000, 0) == 4.0
    assert cost_usd("some-unknown-model", 10, 10) is None


def test_builds_rerankers_from_one_string():
    assert reranker_from_spec("") is None
    assert reranker_from_spec("ollama:qwen3:1.7b").model == "qwen3:1.7b"
    client = anthropic.Anthropic(api_key="x")
    hosted = reranker_from_spec("anthropic:claude-opus-5-5", anthropic_client=client)
    assert isinstance(hosted, ClaudeReranker) and hosted.model == "claude-opus-5-5"


# In a search ----------------------------------------------------------------


class Reverse:
    name, provider, model = "fake:reverse", "fake", "reverse"

    def __init__(self, fail: str | None = None) -> None:
        self.questions: list[str] = []
        self.fail = fail

    def rerank(self, question: str, candidates: list[Candidate]) -> RerankResult:
        self.questions.append(question)
        if self.fail:
            raise ProviderError(self.fail, "down")
        order = [c.name for c in reversed(candidates)]
        return RerankResult(order, "fake", "reverse", 500, 20, 0.0021, 3.0)


def test_search_sends_only_describe_questions_to_the_reranker(catalogue, decision, spans):
    base = Searcher(catalogue)
    reranker = Reverse()
    routed = Searcher(catalogue, router=decision, reranker=reranker)

    q = "an attack that leaves the target burned"
    before = [h.name for h in base.search(q, 8).hits]
    result = routed.search(q, 8)
    assert [h.name for h in result.hits] == list(reversed(before))
    assert result.route == "describe"
    assert result.llm.model_dump() == {
        "provider": "fake",
        "model": "reverse",
        "input_tokens": 500,
        "output_tokens": 20,
        "cost_usd": 0.0021,
        "latency_ms": 3.0,
        "error": None,
    }
    assert "ranked first by reverse" in result.hits[0].why

    span = next(s for s in spans.get_finished_spans() if s.name == "gateway.rerank")
    assert span.attributes["gen_ai.provider.name"] == "fake"
    assert span.attributes["gen_ai.usage.input_tokens"] == 500
    assert span.attributes["gen_ai.usage.output_tokens"] == 20
    assert span.attributes["pokedex.llm.cost_usd"] == 0.0021

    for lookup in ("ripplet", "fast water creatures", "what does fernlynx evolve into"):
        assert routed.search(lookup, 5).llm is None
    assert reranker.questions == [q]


def test_a_failing_reranker_keeps_the_retrieval_order(catalogue, decision, spans):
    q = "an attack that leaves the target burned"
    expected = [h.name for h in Searcher(catalogue).search(q, 8).hits]
    result = Searcher(catalogue, router=decision, reranker=Reverse(fail="timeout")).search(q, 8)
    assert [h.name for h in result.hits] == expected
    assert result.llm.error == "timeout"
    span = next(s for s in spans.get_finished_spans() if s.name == "gateway.rerank")
    assert span.attributes["error.type"] == "timeout"
    assert span.attributes["rerank.fallback"] == "retrieval order kept"
