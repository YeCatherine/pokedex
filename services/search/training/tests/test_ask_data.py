"""The Ask fine-tune: gold filters that match the evals, and training data that never contains them.

Run: uv run pytest training
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from pokedex_search import corpus
from training import ask, build_data

EVALS = Path(__file__).resolve().parents[2] / "evals" / "queries.jsonl"
CASES = [json.loads(line) for line in EVALS.read_text().splitlines() if line.strip()]


@pytest.fixture(scope="module")
def catalogue():
    return corpus.load()


@pytest.fixture(scope="module")
def data():
    return build_data.build(seed=build_data.SEED)


def test_there_are_142_eval_questions_and_each_has_a_gold_filter():
    assert len(CASES) == 142
    assert all(ask.gold(case) for case in CASES)


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_each_gold_filter_selects_exactly_the_creatures_the_eval_expects(case, catalogue):
    assert sorted(ask.select(ask.gold(case), catalogue)) == sorted(case["relevant"])


def test_the_training_data_shares_no_question_with_the_evals(data):
    eval_questions = {build_data.key(c["q"]) for c in CASES}
    for split in ("train", "valid"):
        questions = {build_data.key(e["question"]) for e in data[split]}
        assert questions, split
        overlap = questions & eval_questions
        assert not overlap, f"{split} contains eval questions: {sorted(overlap)[:5]}"


def test_train_and_valid_do_not_share_questions_on_the_same_catalogue(data):
    train = {(e["source"], build_data.key(e["question"])) for e in data["train"]}
    valid = {(e["source"], build_data.key(e["question"])) for e in data["valid"]}
    assert not train & valid


def test_every_example_is_a_chat_whose_answer_is_its_filter(data):
    for e in data["train"][:50] + data["valid"][:10]:
        system, user, assistant = e["messages"]
        assert system == {"role": "system", "content": ask.SYSTEM}
        assert user["content"].endswith(f"Question: {e['question']}")
        assert ask.parse_reply(assistant["content"]) == ask.normalize(e["filter"])


def test_fixture_examples_select_what_they_ask_for(data, catalogue):
    # A label that selects nothing would teach a filter no question means.
    for e in data["train"]:
        if e["source"] == "fixtures":
            assert ask.select(e["filter"], catalogue), e["question"]


def test_every_kind_is_taught_and_both_catalogues_are_used(data):
    kinds = {e["kind"] for e in data["train"]}
    assert {
        "name",
        "typo",
        "type",
        "two-types",
        "move",
        "effect",
        "evolution",
        "superlative",
        "composite",
    } <= kinds
    assert {e["source"] for e in data["train"]} == {"fixtures", "pokeapi"}


def test_the_build_is_deterministic():
    a = build_data.build(seed=build_data.SEED)
    b = build_data.build(seed=build_data.SEED)
    assert [e["question"] for e in a["train"]] == [e["question"] for e in b["train"]]


@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        ('{"types": ["water"]}', {"types": ["water"]}),
        ('```json\n{"move": "Tide-Slap"}\n```', {"move": "tide-slap"}),
        ('<think>\nhmm\n</think>\n{"sort_by": "speed"}', {"sort_by": "speed"}),
        ("water creatures", None),
        ("[1, 2]", None),
        ('{"min_stats": {"speed": "fast"}}', None),
    ],
)
def test_replies_are_read_strictly(reply, expected):
    got = ask.parse_reply(reply)
    assert got == (ask.normalize(expected) if expected is not None else None)


def test_wilson_interval_brackets_the_rate():
    lo, hi = ask.wilson(71, 142)
    assert lo < 0.5 < hi
    assert ask.wilson(142, 142)[1] == 1.0
