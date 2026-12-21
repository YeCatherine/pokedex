# ADR 0003: Check every model answer against the facts; fall back to a facts answer

Status: accepted, 2026-12-18

## Context

A 1.7B local model writes fluent sentences that sometimes cite a creature
it was not shown or invent a number. The page must never show an unchecked
claim, and it must still answer when the model is slow, wrong or absent.

## Options

1. Show the model's answer as is, with a disclaimer.
2. Ask a second model to judge the first.
3. A deterministic check against the retrieved facts, plus a template
   answer written from the same facts as the fallback.

## Decision

Option 3. `answer.grounded` passes an answer only when every cited creature
is one of the hits, no other catalogue creature is named unless the
question named it, and every number appears in the cited creatures' facts
or the question's own filter. Citations are constrained at generation time
too (JSON schema `enum` of the retrieved names). An answer that fails is
replaced by the facts answer and reported as `answer_status: "ungrounded"`.
The same check guards Describe, agent mode and uploaded catalogues.

## Trade-offs

- Gains: facts answers 142/142 grounded; the local model 133/142 on the
  smart-search evals, the other 9 replaced (search-rag.md); Describe 45/45
  (describe-rag.md). Works with no model at all (facts writer, under 1 ms).
- Costs: the check proves where a fact came from, not that it answers the
  question: in agent evals the model compared the wrong pair and passed.
  A correct model answer that words a number differently from the facts
  fails and falls back. The facts answer is plainer prose.

## Consequences

The fallback rate is an operating metric: the Ops page shows it per window
(2 of 9 in the recorded run). A hosted model would go through the same
check.

## Implemented in

- `services/search/src/pokedex_search/answer.py` (`grounded`, `grounded_in_facts`, `facts_answer`, `GroundedAnswering`); `services/search/tests/test_answer.py`
- `services/search/src/pokedex_search/describe.py`, `catalogues/answer.py`, `agent/loop.py`
- `services/search/src/pokedex_search/answer_eval.py` → `services/search/evals/results/search-rag.md`
- `services/search/src/pokedex_search/metrics.py` (fallback and grounded rates for Ops)
