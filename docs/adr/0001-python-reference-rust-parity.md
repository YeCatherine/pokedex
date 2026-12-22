# ADR 0001: Python is the search service of record; Rust is a parity-tested port

Status: accepted, 2026-12-18

## Context

Search is CPU work over a small catalogue: parse the question into a filter,
score with BM25 and vectors, fuse with reciprocal rank fusion. The model
work (embeddings, re-ranking, answers, evals) lives in the Python ecosystem.
The desktop app needs search with no server, and a faster engine could be
needed under load. Two engines that drift apart would give two answers to
one question.

## Options

1. Python only.
2. Rust for the retrieval path, Python for model calls.
3. Rewrite everything in Rust.
4. Python as the reference, a Rust port held to it by a parity test, adopted
   where it pays (in-process on desktop) without moving the service.

## Decision

Option 4. `services/search` (FastAPI) is the service of record. Python
records its top 10 and parsed filter for every eval question in a golden
file; `services/search-rs` (axum) must reproduce them exactly. The Tauri
desktop app links the Rust engine in-process.

## Trade-offs

- Gains: same answers on 142 of 142 eval questions (recall@5 0.9676, MRR
  0.9701 for both); in-process p50 0.55 ms → 0.031 ms, HTTP throughput
  987 → 5,019 req/s (ApacheBench, 32 concurrent, median of 3), server
  memory 201.7 → 9.4 MB, from
  [rust-vs-python.md](../../services/search/evals/results/rust-vs-python.md).
  Desktop Ask works with no network.
- Costs: every retrieval change lands twice. The golden file must be
  regenerated when Python changes (a Python test fails if it is stale).
  The Rust port has the hashing embedder only; model calls stay in Python.

## Consequences

Change retrieval in Python first, regenerate the golden file, then port.
Switch the server path to Rust (option 2) only when request volume makes
the Python path the bottleneck; over HTTP the framework dominates (1.28 ms
→ 0.29 ms p50), so the gain there is small today.

## Implemented in

- `services/search/src/pokedex_search/search.py`, `bm25.py`, `query.py`, `embed.py`: the reference
- `services/search/src/pokedex_search/golden.py` → `services/search/evals/golden/top10.json`; `services/search/tests/test_golden.py`
- `services/search-rs/src/` and `services/search-rs/tests/parity.rs`
- `services/search/src/pokedex_search/vs_rust.py` → `services/search/evals/results/rust-vs-python.md`
- `desktop/src-tauri/` (in-process engine), [desktop/README.md](../../desktop/README.md)
- Longer record: [services/search-rs/README.md](../../services/search-rs/README.md#decision-record)
