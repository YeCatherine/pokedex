# Results

On 21 December 2026, [`35b90d6`](https://github.com/YeCatherine/pokedex/commit/35b90d6f9ca48aacca8635668aec767431c6462b)
passed all seven workspace test targets with the Nx cache disabled. These
runs used offline fixtures on Apple silicon, without a language model.

| Check                      | Result                                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Retrieval on 142 questions | Recall@5 **0.968**, mean reciprocal rank **0.970**. Both exceeded the [0.95 thresholds](../services/search/evals/thresholds.json).                                   |
| Rules planner on 30 tasks  | **30/30 passed**, including 22 answers and 8 correct refusals. Latency p50 1.08 ms, p95 2.57 ms ([agent-rules.md](../services/search/evals/results/agent-rules.md)). |
| Unit and service tests     | **986 passed** across web (405), API (227), Python search (213), shared core (77), mobile (48), Rust search (7) and Rust drops (9).                               |

[Reproduce the results](../README.md#run-the-tests-and-benchmarks) or see the
[coverage requirements and browser suites](testing.md).

The earlier Playwright run used the source now at
[`8326e2e`](https://github.com/YeCatherine/pokedex/commit/8326e2e21d1634e9867de4dbb456c315726dc422).
It passed 244 offline tests (4 skipped), 79 API tests (1 skipped), 14 nearby
tests, 24 Compare remote tests and 14 visual checks. It predates the Pages demo.

## Gateway load test and SLOs

The [objectives and their reasons](slo.md) cover the `list` and `search`
queries. On 21 December 2026 a zero-dependency load generator
(`pnpm load:graphql`, source in [scripts/load](../scripts/load)) ran against the
compose stack at `http://127.0.0.1:8080/graphql`, on an Apple M3 Max that was
also busy (1-minute load average between 5.84 and 9.73 across the two runs on that stack).
All figures come from the committed files in
[scripts/load/results](../scripts/load/results).

| Run                                                 | Result                                                                                                               | Source                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Paced at 1.5 req/s for 180 s (270 requests)         | list p95 **10.5 ms** and search p95 **18.0 ms** (objectives 150 and 300 ms); 0 failed, 0 refused                     | [compose-paced.md](../scripts/load/results/2026-12-21-compose-paced.md)             |
| One client at 16 workers for 15 s (22,288 requests) | 120 served, 22,168 refused with 429, 0 failed; refusals p95 **81.8 ms** (objective 100 ms)                           | [compose-overload.md](../scripts/load/results/2026-12-21-compose-overload.md)       |
| Gateway alone, list only, limits raised, 20 s       | 3,065 req/s, p95 5.5 ms, 0 failed; a host process on fixtures with search off, so not comparable with the rows above | [local-capacity-list.md](../scripts/load/results/2026-12-21-local-capacity-list.md) |

The compose stack limits each client to 120 requests a minute, so one machine
cannot measure its throughput; the paced run stays inside the limit and the
overload run checks the limiter. The catalogue has 30 invented species, the
load generator shared the host with the containers, and peak container CPU was
not measured. Details and caveats are in [docs/slo.md](slo.md).

## Models compared on the same 142 questions

These runs use the 30-creature offline catalogue, so the latencies are not
those of the 1,025 real Pokémon.

Run on 22 December 2026 on an Apple silicon Mac (14 cores, 36 GB), one query
at a time after a warm-up, load average 9 at the start and 22 at the end.
Full table, with tokens and the hosted row: [providers.md](../services/search/evals/results/providers.md).

| Provider                                    | Kind                          | recall@5       | MRR   | p50 / p99 ms   | Memory MB   | Cost per query              |
| ------------------------------------------- | ----------------------------- | -------------- | ----- | -------------- | ----------- | --------------------------- |
| `hashing` (built in)                        | lexical + hashed vectors      | 0.968          | 0.970 | 0.55 / 0.86    | in process  | $0                          |
| Transformers.js `all-MiniLM-L6-v2` (q8)     | in-browser model, run in Node | 0.975          | 0.979 | 2.08 / 4.05    | 149         | $0                          |
| Ollama `all-minilm`                         | local embedder                | 0.976          | 0.979 | 7.86 / 120.13  | 25          | $0                          |
| Ollama `nomic-embed-text`                   | local embedder                | 0.980          | 0.980 | 13.28 / 61.03  | 353         | $0                          |
| `nomic-embed-text` + `qwen3:1.7b` re-ranker | local, routed to 14 of 142    | 0.983          | 0.987 | 12.64 / 649.29 | 353 + 5,057 | $0                          |
| Claude Opus 5.5 re-ranker                   | hosted                        | not run (paid) |       |                |             | list $4 / $20 per 1M tokens |

Answers written by `qwen3:1.7b`: 93.0% passed the grounding check and
7.0% (10 of 142) were replaced by the facts answer; p50 574 ms, p99 2,094 ms,
347 tokens in and 62 out per question. llama.cpp was not installed on this
machine, so its rows say "not run".

What it shows: the small in-browser model nearly matches the local
embedders at a fraction of their latency, which is why the PWA offers it.
On the same embedder the re-ranker adds 0.007 MRR (0.980 → 0.987 with
`nomic-embed-text`; 0.017 over the hashing baseline) and up to 650 ms (p99)
on the 14 of 142 questions it is routed to.

## Python vs Rust, same retrieval

Also on the 30-creature offline catalogue. Over the real one, the Rust port
returns Python's top 10 on all 26 test questions about real species; its speed
there has not been measured.

Run on 22 December 2026, same machine, load average about 4. Full table:
[rust-vs-python.md](../services/search/evals/results/rust-vs-python.md).

|                                 | Python (FastAPI) | Rust (axum)                               |
| ------------------------------- | ---------------- | ----------------------------------------- |
| recall@5 / MRR                  | 0.968 / 0.970    | 0.968 / 0.970 (same top 10 on 142 of 142) |
| in-process p50 / p99 ms         | 0.55 / 0.85      | 0.031 / 0.076                             |
| HTTP p50 / p99 ms               | 1.69 / 2.41      | 0.29 / 0.55                               |
| throughput, req/s (median of 3) | 987              | 5,019                                     |
| server memory MB                | 201.7            | 9.4                                       |

What it shows: Rust is about 5× the throughput at a twentieth of the
memory, but Python answers in under 2.5 ms at p99 here, and in
about 37 ms in-process over the 1,025 real species. That is fast enough, so
Python stays the service of record; the port pays off on
the desktop, where it runs in-process with no Python at all.

[Feature measurements](features.md) also cover earlier Lighthouse
runs (1.0 for accessibility and best practices).
