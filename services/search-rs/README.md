# pokedex-search-rs

A Rust (axum) port of the search service's retrieval path, built to answer one
question with numbers: what does moving the hot path from Python to Rust buy,
and what does it cost?

It ports the parser, structured filter, BM25, hashing vectors and reciprocal
rank fusion. For the desktop app it also runs the decision model (on weights
Python trains and exports) and holds the re-rank contract: prompt, schema,
request body and answer reading, with the HTTP left to the caller
(`Searcher::search_routed` with a `Reranker`). Training, other embedders and
the model clients stay in Python, where the libraries are; the HTTP server
never routes (`route` and `llm` stay null).

```bash
cargo test                                   # unit tests + parity with Python on 142 questions (search, decisions, re-rank request)
cargo run --release                          # POST /search {q, k}, GET /health on PORT (default 5340)
cargo run --release --bin bench              # in-process latency
```

The HTTP contract is the Python one: same request, same response fields
(`route` and `llm` are always null here), same `trace_id` behaviour: a valid
W3C `traceparent` is continued, anything else starts a new trace.

## Tracing

Each request is one `search` server span, a child of the caller's span, with
one child span per stage: `search.parse`, `search.filter`,
`search.lexical`, `search.vector`, `search.fuse` (the Python service's
names, so both implementations read the same in a trace viewer). Attributes:
`search.query_length`, `search.hits`, `search.structured`,
`search.embedder`. The query text itself is never recorded.

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 cargo run --release --bin pokedex-search-rs
```

Without that variable spans are created and dropped (the trace id still
flows). The desktop app builds the library without the `server` feature and
carries no OpenTelemetry code. `tests/spans.rs` checks the span tree, the
parent link to the caller, the trace id, and that no attribute holds the
query.

## Parity

`tests/parity.rs` runs every eval question and requires the exact top 10 and
parsed filter that `python -m pokedex_search.golden` recorded in
`../search/evals/golden/top10.json` (a Python test fails if that file goes
stale). It passes 142 of 142. Changing the fusion constant breaks 5 answers
and fails it; the fuzzy-name length rule changes no eval answer, so a unit
test covers it (`query::tests`).

Those questions run over the 30 offline creatures. A second test in the same
file does the same for the 26 questions about real species in
`../search/evals/visual_real.jsonl`, over the 1,025-species catalogue
(`evals/golden/top10-real.json`). It passes 26 of 26.

`tests/decision_parity.rs` requires Python's intent and rounded confidence
on all 142 questions and each probability within 1e-9
(`evals/golden/decisions.json`); it matches 142 of 142, largest difference
3.3e-16, and failed on all 142 against a stub. `tests/rerank_parity.rs`
requires the request body Python sends for each of the 14 questions it
routes to a model, and no request for the others (`evals/golden/rerank.json`).
`python -m pokedex_search.golden` writes every golden file and the
weights; Python tests fail when any is stale.

## Python vs Rust

Measured over the 30 offline creatures by `python -m pokedex_search.vs_rust` on arm64 Darwin 27.2.0; Python 3.13.17 (uvicorn, 1 worker), Rust release build (axum, tokio multi-thread). Same machine, same client, servers on 127.0.0.1, hashing embedder, no re-ranker. Throughput: 10000 requests of "a ghost that strikes from the shadows" with ApacheBench. Machine load average (1 / 5 / 15 min): 4.18 / 9.13 / 18.33 at the start, 3.88 / 8.42 / 17.65 at the end.

|                                                                                  | Python (FastAPI) | Rust (axum)      |
| -------------------------------------------------------------------------------- | ---------------- | ---------------- |
| recall@5 / MRR (142 cases)                                                       | 0.9676 / 0.9701  | 0.9676 / 0.9701  |
| same top 10 as Python                                                            | —                | 142 of 142       |
| index build ms                                                                   | 4.905            | 2.06             |
| in-process p50 / p99 ms                                                          | 0.55 / 0.85      | 0.031 / 0.076    |
| HTTP p50 / p99 ms (sequential)                                                   | 1.69 / 2.41      | 0.29 / 0.55      |
| throughput req/s, median of 3 (min–max) (ab, 32 concurrent, new connection each) | 987 (967–988)    | 5019 (4942–5023) |
| server memory MB (RSS after load)                                                | 201.7            | 9.4              |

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
