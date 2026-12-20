"""Every model call records the same OpenTelemetry fields, whichever feature made it.

One dashboard query ("tokens, latency and cost per model") only works if the
rerank, the answer and the describe spans all use the same attribute names.
"""

from __future__ import annotations

import pytest
from test_answer import model
from test_describe import fake_llm
from test_llm import Reverse

from pokedex_search import answer as answers
from pokedex_search import describe
from pokedex_search.gateway.decision import DecisionModel
from pokedex_search.gateway.telemetry import call_cost
from pokedex_search.search import Searcher

MODEL_CALL = {
    "gen_ai.operation.name",
    "gen_ai.provider.name",
    "gen_ai.request.model",
    "gen_ai.response.model",
    "gen_ai.usage.input_tokens",
    "gen_ai.usage.output_tokens",
    "pokedex.llm.latency_ms",
    "pokedex.llm.cost_usd",
}


def model_spans(spans):
    return {
        s.name: s.attributes for s in spans.get_finished_spans() if "gen_ai.provider.name" in s.attributes
    }


def test_rerank_answer_and_describe_spans_share_one_schema(catalogue, spans):
    routed = Searcher(catalogue, router=DecisionModel(catalogue), reranker=Reverse())
    routed.search("an attack that leaves the target burned", 8)

    result = Searcher(catalogue).search("fast water creatures", 10)
    top = {c.name: c for c in catalogue}[result.hits[0].name]
    m = model({"answer": f"{top.name} is the fastest ({top.stats['speed']}).", "cited": [top.name]})
    answers.SearchAnswerer(catalogue, model=m).answer("fast water creatures", result)

    index = describe.load()
    d = describe.Describer(*index, answerer=fake_llm("That is fernlynx.", ["fernlynx"]))
    d.describe("small green cat with leaf ears")

    found = model_spans(spans)
    assert set(found) == {"gateway.rerank", "search.answer", "describe.generate"}
    for name, attrs in found.items():
        missing = MODEL_CALL - set(attrs)
        assert not missing, f"{name} lacks {sorted(missing)}"
        assert "gen_ai.system" not in attrs, f"{name} uses the old attribute name"
        assert attrs["pokedex.llm.latency_ms"] >= 0
    # Local models run on this machine: their cost is recorded as zero, not left out.
    assert found["search.answer"]["pokedex.llm.cost_usd"] == 0.0
    assert found["describe.generate"]["pokedex.llm.cost_usd"] == 0.0
    assert found["search.answer"]["gen_ai.usage.input_tokens"] == 200
    assert found["describe.generate"]["gen_ai.response.model"] == "tiny"


@pytest.mark.parametrize(
    ("provider", "model_name", "expected"),
    [
        ("ollama", "qwen3:1.7b", 0.0),
        ("llamacpp", "anything", 0.0),
        ("vllm", "anything", 0.0),
        ("anthropic", "claude-haiku-5-5", 0.00015),
        # A hosted model with no published price stays unknown; it is never guessed.
        ("anthropic", "claude-unknown", None),
    ],
)
def test_cost_is_zero_for_local_models_and_never_guessed_for_hosted_ones(provider, model_name, expected):
    assert call_cost(provider, model_name, 1000, 100) == expected
