Measured by `python -m pokedex_search.vs_rust` on arm64 Darwin 27.2.0; Python 3.13.17 (uvicorn, 1 worker), Rust release build (axum, tokio multi-thread). Same machine, same client, servers on 127.0.0.1, hashing embedder, no re-ranker. Throughput: 10000 requests of "a ghost that strikes from the shadows" with ApacheBench. Other processes kept the machine's load average above 40.

| | Python (FastAPI) | Rust (axum) |
|---|---|---|
| recall@5 / MRR (142 cases) | 0.9676 / 0.9701 | 0.9676 / 0.9701 |
| same top 10 as Python | — | 142 of 142 |
| index build ms | 5.06 | 3.244 |
| in-process p50 / p99 ms | 0.52 / 0.86 | 0.031 / 0.079 |
| HTTP p50 / p99 ms (sequential) | 1.28 / 1.9 | 0.29 / 0.62 |
| throughput req/s (ab, 32 concurrent, new connection each) | 1360 | 24315 |
| server memory MB (RSS after load) | 183.1 | 11.0 |
