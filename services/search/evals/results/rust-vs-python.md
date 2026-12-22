Measured by `python -m pokedex_search.vs_rust` on arm64 Darwin 27.2.0; Python 3.13.17 (uvicorn, 1 worker), Rust release build (axum, tokio multi-thread). Same machine, same client, servers on 127.0.0.1, hashing embedder, no re-ranker. Throughput: 10000 requests of "a ghost that strikes from the shadows" with ApacheBench. Machine load average (1 / 5 / 15 min): 4.18 / 9.13 / 18.33 at the start, 3.88 / 8.42 / 17.65 at the end.

| | Python (FastAPI) | Rust (axum) |
|---|---|---|
| recall@5 / MRR (142 cases) | 0.9676 / 0.9701 | 0.9676 / 0.9701 |
| same top 10 as Python | — | 142 of 142 |
| index build ms | 4.905 | 2.06 |
| in-process p50 / p99 ms | 0.55 / 0.85 | 0.031 / 0.076 |
| HTTP p50 / p99 ms (sequential) | 1.69 / 2.41 | 0.29 / 0.55 |
| throughput req/s, median of 3 (min–max) (ab, 32 concurrent, new connection each) | 987 (967–988) | 5019 (4942–5023) |
| server memory MB (RSS after load) | 201.7 | 9.4 |
