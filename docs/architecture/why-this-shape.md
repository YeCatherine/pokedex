# Why this shape, not simpler

A Pokédex does not need four backends. Each one is here because it
answers a question this project set out to measure, and each has a
simpler fallback, written down below. The [architecture decision
records](../adr/README.md) hold the full trade-offs.

| Piece                                 | Why it exists                                                                                                                                                                                                                                           | The simpler option, and why not (yet)                                                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **pokedex-api** (NestJS, GraphQL)     | One door for three clients: it caches PokéAPI, caps the cost of each query, relays streamed answers and holds per-client limits. ([ADR 0007](../adr/0007-one-graphql-gateway.md))                                                                     | Clients call PokéAPI and the search service directly. Then the web, Expo and desktop apps would each repeat the cache, the limits and the retry rules.                                  |
| **services/search** (Python, FastAPI) | Retrieval, the grounding check, the agent and the evals. Python is where the model libraries and the eval tooling are. ([ADR 0001](../adr/0001-python-reference-rust-parity.md), [0004](../adr/0004-local-models-via-openai-compatible-gateway.md)) | Search inside the Node gateway. It would work for BM25 alone, but every model, eval and fine-tuning step would need a second ecosystem.                                                 |
| **services/search-rs** (Rust, axum)   | A measurement, not a second product: the same retrieval, held to the same top 10 on all 142 questions. The plan gave it a fixed 5-day budget and a narrow scope (retrieval only; no model gateway). The desktop app embeds it to answer offline, with the decision model ported so it decides offline too. | Drop it. The service of record stays Python either way; the port shows what moving the hot path would buy ([measured](../results.md#python-vs-rust-same-retrieval)) and what it costs: two code bases, kept equal by a parity test. |
| **services/drops-rs** (Rust)          | Location and catch rules for Drops nearby. Spawns are deterministic per place and time window, so the rules sit in one small service with their own tests.                                                                                              | Fold it into the API. This is the weakest case for a separate service: it is small, and if it stays small, merging it is the simpler choice.                                            |

Not built, on purpose: no vector database (1,025 entries fit in memory,
index in about 0.4 s and answer in 24 ms at p50, 37 ms at p99:
[catalogue-size.md](../../services/search/evals/results/catalogue-size.md)), no message queue, no Kubernetes, no user accounts. The
hosted model is wired in but never called: a run costs money, so it needs
the owner's go-ahead.
