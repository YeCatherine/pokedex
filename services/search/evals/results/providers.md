# Providers: one eval run, every provider on this machine

Run on 2026-12-22 on arm64 Darwin 27.2.0, Python 3.13.17 by `python evals/report.py --rerank ollama:qwen3:1.7b --json evals/results/providers.json`.
Machine load average (1 / 5 / 15 min): 9.42 / 8.81 / 16.11 at the start, 22.37 / 17.37 / 18.76 at the end.

| Job | Provider | Status | recall@5 | MRR | grounded | fell back to facts | cites relevant | p50 ms | p95 ms | p99 ms | memory MB | tokens in / out per query | cost per query | queries |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| retrieval | `hashing` | run | 0.968 | 0.970 | — | — | — | 0.55 | 0.70 | 0.86 | in-process | — | $0 (local) | 142 |
| retrieval | `ollama:all-minilm` | run | 0.976 | 0.979 | — | — | — | 7.86 | 10.61 | 120.13 | 25 (ollama /api/ps) | — | $0 (local) | 142 |
| retrieval | `ollama:nomic-embed-text` | run | 0.980 | 0.980 | — | — | — | 13.28 | 20.10 | 61.03 | 353 (ollama /api/ps) | — | $0 (local) | 142 |
| retrieval | `transformersjs:Xenova/all-MiniLM-L6-v2` | run | 0.975 | 0.979 | — | — | — | 2.08 | 3.38 | 4.05 | 149 RSS (transformersjs process) | — | $0 (local) | 142 |
| retrieval | `llamacpp:nomic-embed-text` | not run: server not reachable at http://127.0.0.1:5320/v1 | — | — | — | — | — | — | — | — | — | — | — | — |
| retrieval + rerank | `hashing + rerank ollama:qwen3:1.7b` | run, 14 model calls | 0.969 | 0.975 | — | — | — | 2.20 | 442.79 | 2233.17 | in-process + 5057 (ollama /api/ps) | 43.5 / 4.5 | $0 (local) | 142 |
| retrieval + rerank | `ollama:all-minilm + rerank ollama:qwen3:1.7b` | run, 14 model calls | 0.979 | 0.994 | — | — | — | 9.26 | 486.29 | 830.50 | 25 (ollama /api/ps) + 5057 (ollama /api/ps) | 43.2 / 4.8 | $0 (local) | 142 |
| retrieval + rerank | `ollama:nomic-embed-text + rerank ollama:qwen3:1.7b` | run, 14 model calls | 0.983 | 0.987 | — | — | — | 12.64 | 425.31 | 649.29 | 353 (ollama /api/ps) + 5057 (ollama /api/ps) | 43.7 / 4.6 | $0 (local) | 142 |
| retrieval + rerank | `transformersjs:Xenova/all-MiniLM-L6-v2 + rerank ollama:qwen3:1.7b` | run, 14 model calls | 0.980 | 0.990 | — | — | — | 2.16 | 483.44 | 546.16 | 129 RSS (transformersjs process) + 5057 (ollama /api/ps) | 43.5 / 4.7 | $0 (local) | 142 |
| retrieval + rerank | `llamacpp:nomic-embed-text + rerank ollama:qwen3:1.7b` | not run: server not reachable at http://127.0.0.1:5320/v1 | — | — | — | — | — | — | — | — | — | — | — | — |
| answer | `facts` | run | — | — | 100.0% | — | 96.5% | 0.00 | 0.01 | 0.02 | in-process | — | $0 (local) | 142 |
| answer | `ollama:qwen3:1.7b` | run | — | — | 93.0% | 7.0% | 96.5% | 574.49 | 1307.45 | 2093.67 | 5057 (ollama /api/ps) | 347.1 / 61.9 | $0 (local) | 142 |
| rerank | `anthropic:claude-opus-5-5` | not run: paid | — | — | — | — | — | — | — | — | — | — | list $4.00 / $20.00 per 1M tokens in/out | — |

Gate (`evals/thresholds.json` on every retrieval row: recall_at_5 ≥ 0.95, mrr ≥ 0.95):
- PASS

How to read it and rerun it: evals/README.md.
