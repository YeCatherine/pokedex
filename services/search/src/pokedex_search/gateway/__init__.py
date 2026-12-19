"""Model Gateway: one contract per model job, many providers behind it.

- Embeddings: `Embedder` (embed.py). Providers: the built-in hashing
  embedder, and any OpenAI-compatible server (Ollama, llama.cpp
  `llama-server`, vLLM) through `OpenAICompatibleEmbedder`.
- Re-ranking with an LLM: `Reranker` (rerank.py). Providers: the hosted
  Claude API (official SDK) and the same OpenAI-compatible servers.
- Routing: a small non-LLM decision model (decision.py) decides which
  questions need the LLM at all.

`providers.from_spec("ollama:nomic-embed-text")` builds a provider from one
string, so the service, the evals and the comparison use the same names.
"""
