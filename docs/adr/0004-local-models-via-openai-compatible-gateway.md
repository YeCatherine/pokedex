# ADR 0004: Local models behind one OpenAI-compatible model gateway

Status: accepted, 2026-12-18

## Context

The service needs embeddings, re-ranking and answer writing. It must run on
a laptop with no paid API, on a customer's own server (llama.cpp, vLLM) and,
if wanted, on a hosted model, and the evals must compare all of them with
the same names.

## Options

1. One SDK per provider, called directly from search code.
2. A framework (LangChain or similar) for provider abstraction.
3. A small gateway: one contract per job (`Embedder`, `Reranker`, answer
   writer), providers chosen by one string, one HTTP client for the
   OpenAI-compatible API that Ollama, llama.cpp, vLLM and the
   Transformers.js server all speak; a separate adapter only for the hosted
   provider.

## Decision

Option 3. One string picks the provider for each job:
`SEARCH_EMBEDDER` (`hashing`, the built-in default, or `ollama:`,
`llamacpp:`, `vllm:`, `transformersjs:<model>`), `SEARCH_RERANKER` (the
same servers, or `anthropic:<model>`) and `SEARCH_ANSWER_LLM` (e.g.
`ollama:qwen3:1.7b`). Every model call emits the same
telemetry (tokens, latency, cost from a price table; unknown models get no
cost rather than a guess). The default needs no model.

## Trade-offs

- Gains: the provider report runs every suite against every provider that
  answers on the machine, from one command (`evals/report.py`); a missing
  server is a `not run` row, not an error. Swapping providers is
  configuration. Local runs cost $0.
- Costs: only what the OpenAI-compatible API exposes is used (no
  provider-specific features). The hosted path is code-complete but was
  never called (paid); its row says so. Model quality on this hardware is
  modest (qwen3:1.7b): it is why ADR 0003 and ADR 0010 exist.

## Consequences

A new provider is a URL default in `providers.py` if it speaks the
OpenAI-compatible API. Deploy passes no API key to any container, so the
hosted model cannot be switched on from `.env`.

## Implemented in

- `services/search/src/pokedex_search/gateway/openai_compat.py`, `providers.py`, `rerank.py`, `telemetry.py`, `prices.py`
- `services/search/inbrowser/server.mjs` (Transformers.js served over the same API)
- `services/search/tests/test_gateway.py`, `test_llm.py`, `test_telemetry.py`
- `services/search/evals/report.py` → `services/search/evals/results/providers.md`
- [services/search/README.md](../../services/search/README.md#model-gateway)
