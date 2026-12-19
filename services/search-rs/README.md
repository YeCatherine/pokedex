# pokedex-search-rs

A Rust (axum) port of the search service's retrieval path, built to answer one
question with numbers: what does moving the hot path from Python to Rust buy,
and what does it cost?

It ports the parser, structured filter, BM25, hashing vectors and reciprocal
rank fusion. It does **not** port the model gateway (other embedders, decision
model, LLM re-ranker): those stay in Python, where the libraries are.

```bash
cargo test                                   # unit tests + parity with Python on 142 questions
cargo run --release                          # POST /search {q, k}, GET /health on PORT (default 5340)
cargo run --release --bin bench              # in-process latency
```

The HTTP contract is the Python one: same request, same response fields
(`route` and `llm` are always null here), same `trace_id` behaviour: a valid
W3C `traceparent` is continued, anything else starts a new trace. This port
creates no spans and exports nothing; the id lets a caller join its own trace.

## Parity

`tests/parity.rs` runs every eval question and requires the exact top 10 and
parsed filter that `python -m pokedex_search.golden` recorded in
`../search/evals/golden/top10.json` (a Python test fails if that file goes
stale). It passes 142 of 142. Changing the fusion constant breaks 5 answers
and fails it; the fuzzy-name length rule changes no eval answer, so a unit
test covers it (`query::tests`).

## Python vs Rust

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

Reproduce: see `python -m pokedex_search.vs_rust --help` in `../search`.

## Decision record

**Context.** Search is CPU work over a small catalogue: parse, filter, score,
fuse. The Python service answers in about half a millisecond in-process, well
inside any user-facing budget. The question was whether a Rust port is worth
running.

**Options.** (1) Keep Python only. (2) Rust for the retrieval path, Python for
the model gateway. (3) Rewrite everything in Rust.

**Measured.** Same answers on all 142 questions. In-process p50 0.52 ms →
0.031 ms; over HTTP the network and framework dominate (1.28 ms → 0.29 ms);
throughput about 18 × and memory about 17 × smaller.

**Choice.** Keep Python as the service of record and the Rust port as a
measured option, kept honest by the parity test. Switch to (2) when request
volume makes the server count or memory matter; at this catalogue size and
traffic it does not. (3) is not worth it: the model gateway is I/O-bound on
model calls (hundreds of ms), where the language makes no difference, and the
ML libraries are in Python.

**Trade-off.** Two implementations of the same rules cost upkeep; the golden
file and parity test turn every divergence into a failing test instead of a
silent difference.
