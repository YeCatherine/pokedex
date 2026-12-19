Measured by `python -m pokedex_search.compare` on arm64 Darwin 27.2.0, Python 3.13.17; 142 eval cases, latency = embedding the query + search, one query at a time after a warm-up.

| Provider | recall@5 | MRR | paraphrase recall@5 | effect recall@5 | p50 ms | p99 ms | memory MB | LLM calls (tokens in/out) | cost |
|---|---|---|---|---|---|---|---|---|---|
| `hashing` | 0.968 | 0.970 | 0.511 | 0.978 | 0.55 | 0.88 | in-process | — | $0 (local) |
| `ollama:all-minilm` | 0.976 | 0.979 | 0.659 | 0.956 | 9.54 | 32.03 | 25 (ollama /api/ps) | — | $0 (local) |
| `transformersjs:Xenova/all-MiniLM-L6-v2` | 0.975 | 0.979 | 0.644 | 0.956 | 1.95 | 4.1 | 151 RSS (transformersjs process) | — | $0 (local) |
| `ollama:nomic-embed-text` | 0.980 | 0.980 | 0.711 | 0.978 | 12.41 | 17.29 | 353 (ollama /api/ps) | — | $0 (local) |
| `llamacpp:nomic-embed-text` | 0.980 | 0.980 | 0.711 | 0.978 | 5.7 | 10.7 | 262 file + 33 RSS (llama-server) | — | $0 (local) |
| `hashing + rerank ollama:qwen3:1.7b` | 0.969 | 0.975 | 0.533 | 0.978 | 1.16 | 770.88 | in-process; reranker 5101 (ollama /api/ps) | 14 (6177/639) | $0 (local) |
| `ollama:all-minilm + rerank ollama:qwen3:1.7b` | 0.979 | 0.994 | 0.719 | 0.956 | 12.26 | 986.55 | 25 (ollama /api/ps); reranker 5101 (ollama /api/ps) | 14 (6130/676) | $0 (local) |
| `transformersjs:Xenova/all-MiniLM-L6-v2 + rerank ollama:qwen3:1.7b` | 0.980 | 0.990 | 0.726 | 0.956 | 2.89 | 902.04 | 104 RSS (transformersjs process); reranker 5101 (ollama /api/ps) | 14 (6173/667) | $0 (local) |
| `ollama:nomic-embed-text + rerank ollama:qwen3:1.7b` | 0.983 | 0.987 | 0.748 | 0.978 | 14.32 | 854.38 | 353 (ollama /api/ps); reranker 5101 (ollama /api/ps) | 14 (6209/650) | $0 (local) |
| `llamacpp:nomic-embed-text + rerank ollama:qwen3:1.7b` | 0.983 | 0.987 | 0.748 | 0.978 | 11.93 | 706.33 | 262 file + 30 RSS (llama-server); reranker 5101 (ollama /api/ps) | 14 (6209/657) | $0 (local) |
