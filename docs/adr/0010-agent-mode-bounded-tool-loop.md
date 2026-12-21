# ADR 0010: Agent mode is a bounded tool loop with a rules planner by default

Status: accepted, 2026-12-20

## Context

Some questions need more than one lookup ("compare the two fastest water
types", "which ghost creature is heaviest and what does it evolve into").
An open-ended LLM agent can loop, invent tool arguments and answer things
outside the catalogue. The local model available (qwen3:1.7b) is small.

## Options

1. A free-running LLM agent with tools.
2. No agent: one search per question.
3. A loop with hard limits, typed read-only tools, a guard in front, the
   grounding check at the end, and two planners: deterministic rules
   (default) and the model (opt-in), with the rules taking over when the
   model fails.

## Decision

Option 3. Four tools (`search`, `get_creature`, `compare`, `evolution`).
At most 6 tool calls, 20 s and 4 000 model tokens per run; `stopped_by`
says which limit ended it. Unsafe and off-topic questions are refused
before any tool runs. `AGENT_LLM=ollama:qwen3:1.7b` lets the model choose
tool calls; one invalid call may be corrected, a second, a server error or
an ungrounded answer hands over to the rules. Events stream like search
(`plan`, `tool_call`, `tool_result`, `delta`, `final`).

## Trade-offs

- Gains: rules planner 30/30 on the agent evals (p50 1 ms, 0 tokens); the
  guard's 8 refusals were right in every run; every step is a span.
- Costs: the model planner passes 24/30 (p50 1.2 s, p95 2.7 s, 44 979
  tokens for 30 tasks), and 6 of its 16 kept answers were grounded but
  wrong (wrong tool choice passes the grounding check). The rules planner
  only covers question shapes the parser knows.

## Consequences

The model planner stays opt-in until it beats the rules on the eval gate
(0.95 pass rate, enforced for the rules planner in tests). Ops counts agent
runs as route `agent`; the gateway's `/ops/summary` does not relay the
per-tool block yet.

## Implemented in

- `services/search/src/pokedex_search/agent/loop.py` (`AgentLimits`, `Agent`), `guard.py`, `planner.py`, `tools.py`, `evals.py`
- `services/search/tests/test_agent.py`, `test_agent_evals.py`; `services/search/evals/agent_tasks.jsonl`, `agent_thresholds.json`
- `services/search/evals/results/agent-rules.md`, `agent-model.md`
- `packages/pokedex-api/src/agent/` (relay of `POST /agent/stream`)
- `packages/pokedex-core/src/agentStream.ts` (`applyAgentEvent`, `stopAgent`); `mobile/app/search.tsx` (Agent mode)
