"""The agent eval set: at least 20 tasks, kept apart from the guard's templates, above the threshold."""

from __future__ import annotations

import json

from pokedex_search.agent import Agent
from pokedex_search.agent.evals import THRESHOLDS, check, load_tasks, run_eval
from pokedex_search.agent.guard import OFF_TOPIC
from pokedex_search.gateway.decision import training_set


def test_the_eval_set_has_enough_tasks_of_each_kind():
    tasks = load_tasks()
    assert len(tasks) >= 20
    assert len({t.id for t in tasks}) == len(tasks)
    refusals = {t.expect.get("refusal") for t in tasks if t.expect["status"] == "refused"}
    assert refusals == {"unsafe", "out_of_scope"}
    tools = {tool for t in tasks for tool in t.expect.get("tools", [])}
    assert tools == {"search", "get_creature", "compare", "evolution"}


def test_no_eval_question_is_a_training_template(catalogue):
    templates = {q.lower() for q in OFF_TOPIC} | {q.lower() for q, _ in training_set(catalogue)}
    assert not [t.question for t in load_tasks() if t.question.lower() in templates]


def test_a_wrong_answer_is_a_miss():
    task = load_tasks()[0]
    events = [
        ("tool_call", {"tool": "search"}),
        ("final", {"answer_status": "ok", "answer": {"text": "ripplet (94).", "cited": ["ripplet"]}}),
    ]
    misses = check(task, events)
    assert any("compare" in m for m in misses)
    assert any("reefray" in m for m in misses)


def test_the_rules_planner_passes_the_threshold(catalogue, searcher):
    threshold = json.loads(THRESHOLDS.read_text())["pass_rate"]
    report = run_eval(Agent(catalogue, searcher), load_tasks())
    failed = [(r["id"], r["misses"]) for r in report["results"] if not r["passed"]]
    assert report["pass_rate"] >= threshold, failed
