"""The Ask eval scores replies strictly and counts what it cannot read."""

from __future__ import annotations

import json

import httpx

from pokedex_search import corpus
from pokedex_search.gateway.openai_compat import OpenAICompatibleClient
from training import ask, eval_ask


def server(reply_for):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        seen.append(body)
        question = body["messages"][1]["content"].rsplit("Question: ", 1)[1]
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": reply_for(question)}}],
                "usage": {"prompt_tokens": 700, "completion_tokens": 12},
            },
        )

    client = OpenAICompatibleClient("http://llm.test/v1", transport=httpx.MockTransport(handler))
    return client, seen


def test_a_model_is_scored_on_exact_filters_and_valid_json():
    catalogue = corpus.load()
    todo = eval_ask.cases()[:6]
    golds = {c["q"]: ask.gold(c) for c in todo}
    answers = {todo[0]["q"]: ask.compact(golds[todo[0]["q"]]), todo[1]["q"]: '{"names": ["nobody"]}'}
    client, seen = server(lambda q: answers.get(q, "I think it is a cat"))
    results = eval_ask.run_model("ollama:tiny", catalogue, todo, client=client)
    row = eval_ask.score("ollama:tiny", results)
    assert (row["n"], row["exact"], row["valid"]) == (6, 1, 2)
    assert row["tokens"] == {"input": 4200, "output": 72}
    # The request is the gateway's: no JSON mode, thinking off, temperature 0; plus one warm-up call.
    assert len(seen) == 7
    assert "response_format" not in seen[1]
    assert seen[1]["reasoning_effort"] == "none" and seen[1]["temperature"] == 0


def test_the_rules_baseline_is_scored_on_the_same_gold():
    catalogue = corpus.load()
    todo = [c for c in eval_ask.cases() if c["kind"] in ("type", "move")][:6]
    row = eval_ask.score("rules", eval_ask.run_rules(catalogue, todo))
    assert row["n"] == 6 and row["valid"] == 6
    assert row["exact"] == 6  # the parser handles plain type and move questions


def test_the_markdown_table_has_one_row_per_configuration():
    catalogue = corpus.load()
    todo = eval_ask.cases()[:3]
    rows = [eval_ask.score("rules", eval_ask.run_rules(catalogue, todo))]
    table = eval_ask.markdown(rows)
    assert "| `rules` | " in table and "| name | 3 | " in table


def test_fewshot_examples_come_from_training_data_and_never_from_the_evals():
    catalogue = corpus.load()
    turns = eval_ask.fewshot(catalogue)
    assert len(turns) == 2 * len(eval_ask.FEWSHOT_KINDS)
    assert [t["role"] for t in turns[:2]] == ["user", "assistant"]
    eval_questions = {c["q"].lower() for c in eval_ask.cases()}
    asked = {t["content"].rsplit("Question: ", 1)[1].lower() for t in turns if t["role"] == "user"}
    assert not asked & eval_questions
    client, seen = server(lambda q: "{}")
    eval_ask.run_model("ollama:tiny@fewshot", catalogue, eval_ask.cases()[:1], client=client)
    assert seen[-1]["model"] == "tiny"
    assert len(seen[-1]["messages"]) == 2 + len(turns)
