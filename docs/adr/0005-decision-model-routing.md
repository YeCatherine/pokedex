# ADR 0005: A small decision model decides when a question needs an LLM

Status: accepted, 2026-12-18

## Context

Most questions are names, filters or evolution lookups that rules and
indexes answer exactly in about a millisecond. A few are descriptive ("an
attack that leaves the target burned") and benefit from an LLM re-ranker,
which costs seconds and tokens. Calling the model for every question wastes
both and adds a failure point.

## Options

1. Always call the LLM.
2. Never call it (retrieval only).
3. Ask the LLM to classify first (one more model call).
4. A non-LLM classifier (character n-grams + logistic regression) that
   names the intent; only `describe` goes to the re-ranker.

## Decision

Option 4. `DecisionModel` is trained at start-up (about 0.04 s) on 484
templated questions built from the catalogue, written apart from the eval
questions (a test checks none is shared). Intents: lookup, filter,
evolution, describe. The agent's guard reuses the recipe for its scope
model.

## Trade-offs

- Gains: the re-ranker runs on 14 of 142 eval questions, so per-question
  model tokens stay low (about 44 in / 5 out on average) while recall@5
  rises from 0.980 to 0.983 with `nomic-embed-text`. The route is a
  `gateway.decide` span with intent and confidence.
- Costs: picks the right intent 138 of 142 times (0.972), but the templates
  were revised once after a first score of 0.81, so this is not a held-out
  number. A misrouted descriptive question gets retrieval order only. The
  re-ranker's p95 is still about 2.9 s on this machine when it runs.

## Consequences

Retraining is part of start-up, so template changes ship with the code. A
new intent needs templates and a mapping in `KIND_TO_INTENT` for the evals.

## Implemented in

- `services/search/src/pokedex_search/gateway/decision.py` (`DecisionModel`, `INTENTS`, `KIND_TO_INTENT`)
- `services/search/src/pokedex_search/search.py` (routing before `_rerank`)
- `services/search/src/pokedex_search/agent/guard.py` (same recipe for scope)
- `services/search/tests/test_llm.py` (no shared questions; intent accuracy)
