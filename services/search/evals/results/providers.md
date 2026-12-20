# Providers: one eval run, every provider on this machine

Run on 2026-12-20 on arm64 Darwin 27.2.0, Python 3.13.17 by `python evals/report.py --rerank ollama:qwen3:1.7b --json providers.json`.
Machine load average (1 / 5 / 15 min): 23.27 / 73.26 / 87.40 at the start, 106.35 / 143.89 / 122.05 at the end.
The 1-minute load was above 40: latencies were measured on a busy machine and are higher than on an idle one.

| Job | Provider | Status | recall@5 | MRR | grounded | fell back to facts | cites relevant | p50 ms | p95 ms | tokens in / out per query | cost per query | queries |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| retrieval | `hashing` | run | 0.968 | 0.970 | — | — | — | 1.44 | 3.05 | — | $0 (local) | 142 |
| retrieval | `ollama:all-minilm` | run | 0.976 | 0.979 | — | — | — | 27.69 | 71.50 | — | $0 (local) | 142 |
| retrieval | `ollama:nomic-embed-text` | run | 0.980 | 0.980 | — | — | — | 32.68 | 111.37 | — | $0 (local) | 142 |
| retrieval | `transformersjs:Xenova/all-MiniLM-L6-v2` | not run: server not reachable at http://127.0.0.1:5330/v1 | — | — | — | — | — | — | — | — | — | — |
| retrieval | `llamacpp:nomic-embed-text` | not run: server not reachable at http://127.0.0.1:5320/v1 | — | — | — | — | — | — | — | — | — | — |
| retrieval + rerank | `hashing + rerank ollama:qwen3:1.7b` | run, 14 model calls | 0.969 | 0.975 | — | — | — | 5.13 | 2880.21 | 43.5 / 4.5 | $0 (local) | 142 |
| retrieval + rerank | `ollama:all-minilm + rerank ollama:qwen3:1.7b` | run, 14 model calls | 0.979 | 0.994 | — | — | — | 29.16 | 2942.81 | 43.2 / 4.8 | $0 (local) | 142 |
| retrieval + rerank | `ollama:nomic-embed-text + rerank ollama:qwen3:1.7b` | run, 14 model calls | 0.983 | 0.987 | — | — | — | 47.10 | 2919.39 | 43.7 / 4.6 | $0 (local) | 142 |
| retrieval + rerank | `transformersjs:Xenova/all-MiniLM-L6-v2 + rerank ollama:qwen3:1.7b` | not run: server not reachable at http://127.0.0.1:5330/v1 | — | — | — | — | — | — | — | — | — | — |
| retrieval + rerank | `llamacpp:nomic-embed-text + rerank ollama:qwen3:1.7b` | not run: server not reachable at http://127.0.0.1:5320/v1 | — | — | — | — | — | — | — | — | — | — |
| answer | `facts` | run | — | — | 100.0% | — | 96.5% | 0.01 | 0.06 | — | $0 (local) | 142 |
| answer | `ollama:qwen3:1.7b` | run | — | — | 93.7% | 6.3% | 96.5% | 1636.70 | 6777.45 | 347.1 / 61.9 | $0 (local) | 142 |
| rerank | `anthropic:claude-opus-5-5` | not run: paid | — | — | — | — | — | — | — | — | list $4.00 / $20.00 per 1M tokens in/out | — |

Gate (`evals/thresholds.json` on every retrieval row: recall_at_5 ≥ 0.95, mrr ≥ 0.95):
- PASS

How to read it and rerun it: evals/README.md.
