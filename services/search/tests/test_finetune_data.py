import json

from pokedex_search import corpus
from pokedex_search.evals import load_cases
from pokedex_search.finetune_data import PHRASINGS, examples


def test_examples_use_the_service_prompt_and_rank_the_right_creatures_first():
    rows = examples()
    catalogue = corpus.load()
    moves = {m.name for c in catalogue for m in c.moves}
    rare = [m for m in moves if sum(m in {x.name for x in c.moves} for c in catalogue) < 8]
    assert len(rows) == len(rare) * len(PHRASINGS) == 40
    for row in rows:
        system, user, answer = row["messages"]
        assert (system["role"], user["role"], answer["role"]) == ("system", "user", "assistant")
        ranking = json.loads(answer["content"])["ranking"]
        relevant = row["relevant"]
        assert set(ranking[: len(relevant)]) == set(relevant)
        assert len(ranking) == len(set(ranking)) <= 8
        for name in ranking:
            assert f". {name}: " in user["content"]


def test_no_training_question_is_an_eval_question():
    asked = {c.q.lower() for c in load_cases()}
    assert [r["question"] for r in examples() if r["question"].lower() in asked] == []
