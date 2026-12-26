**Live demo:** [yecatherine.github.io/pokedex](https://yecatherine.github.io/pokedex/)

The demo shows real Pokémon, read from [PokéAPI](https://pokeapi.co) by your browser, with Find, Describe, Explore, Compare, the Collection and a guided tour. Ask, the agent, drops nearby and your own data need the full local stack (`pnpm dev`, below).

# Pokédex: AI search on web, phone and desktop

An AI-first Pokédex. Ask a question in plain words and it answers with
retrieval-augmented search: BM25 and vectors fused with RRF, and a grounded
answer streamed from a **local** model. The answer cites only creatures the
search returned, and a facts answer replaces any reply that fails the
grounding check. You can also find a creature by describing its looks or
hand a multi-step question to a bounded agent. The models run locally
(Ollama, llama.cpp, vLLM) or in the browser (Transformers.js); a hosted model
is wired in but never called.

The same domain package serves three clients: a web app (PWA), an Expo app
for iOS and Android, and a Tauri desktop app. Behind them sit a NestJS
GraphQL gateway, a Python search service with a Rust parity port, and a Rust
location service. One Nx monorepo builds and tests all of it. The app runs on
all 1,025 real Pokémon from PokéAPI; the automated tests use a small offline
catalogue so they never depend on the network.

![Product tour: Explore, Ask, Describe it, Detail, Compare, Drops nearby, Collection, light theme](docs/demo/pokedex-tour.gif)

| Ask: grounded answer                                                                                                                                                           | Describe it: search by looks                                                                                                | Drops nearby (Rust service)                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/02-ask.png" width="300" alt="Ask page: lightning mouse-like creature understood as type electric, a grounded answer and its matches: Pawmi, Pawmo, Pichu"> | <img src="docs/demo/03-describe.png" width="300" alt="Describe it page with on-device matches and the optional model card"> | <img src="docs/demo/06-nearby.png" width="300" alt="Drops nearby: creatures within walking distance with direction and time left"> |

| Phone web                                                                    | Phone web                                                            | iOS app (simulator)                                                                                                          | Android app (emulator)                                                                                                          |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/phone-explore.png" width="180" alt="Explore on a phone"> | <img src="docs/demo/phone-ask.png" width="180" alt="Ask on a phone"> | <img src="docs/demo/native-ios-list.png" width="180" alt="Expo app on the iOS simulator: list of real Pokémon with sprites"> | <img src="docs/demo/native-android-detail.png" width="180" alt="Expo app on the Android emulator: Pikachu detail with artwork"> |

![The live demo's guided tour: the Smart search step, spotlit, in the dark theme](docs/demo/pages-demo-tour.png)

[MP4 version of the tour](docs/demo/pokedex-tour.mp4) · more stills in [docs/demo](docs/demo) · the tour is a Playwright script that runs on real PokéAPI data ([testing.md](docs/testing.md#recording-the-demo))

## What is in it

- **Smart search** (web and Expo) puts four modes in one place:
  - **Find:** instant results on the device.
  - **Ask:** a question becomes a typed filter, then a grounded, streamed answer that you can stop.
  - **Describe:** find a creature by its looks, optionally with an in-browser model.
  - **Agent:** a bounded tool loop of at most 6 calls, 20 s and 4 000 tokens.
- **Explore:** faceted search with every bit of state in the URL. Also detail
  pages, Compare (loaded as a federated module), an offline collection, and
  8 languages.
- **Your data:** upload a CSV or JSON catalogue, check the inferred column
  mapping, then search and ask it with the same pipeline.
- **Drops nearby:** creatures appear in map cells around you on an
  OpenStreetMap map, and the server checks every catch.
- **Ops:** latency per stage, fallback and grounded rates, errors, tokens and
  cost per request. OpenTelemetry traces run from the gateway to the model.

Each feature in detail, with its dated measurements:
[docs/features.md](docs/features.md).

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    W["Web app / PWA<br/>packages/pokedex"]
    M["Expo app<br/>mobile/"]
    D["Desktop app<br/>Tauri, desktop/"]
  end
  Core["@pokedex/core<br/>search rules, typed GraphQL,<br/>stream reducers"]
  TB["In-browser model<br/>Transformers.js, opt-in"]
  API["pokedex-api, NestJS<br/>GraphQL + REST gateway<br/>cache, budgets, SSE relay, Ops"]
  PA[("PokeAPI")]
  S["services/search, Python<br/>hybrid retrieval, grounding,<br/>agent, own catalogues"]
  GW["model gateway<br/>OpenAI-compatible"]
  LM[("Local models<br/>Ollama, llama.cpp, vLLM")]
  DR["services/drops-rs, Rust<br/>spawns, catch rules"]
  RS["services/search-rs, Rust<br/>parity port, in-process"]
  W --> Core
  M --> Core
  W -. opt-in .-> TB
  W -->|GraphQL, SSE| API
  M -->|GraphQL, SSE| API
  D -->|embeds the web build| W
  D -->|offline Ask| RS
  API -->|budgeted reads| PA
  API -->|search, ask, agent, catalogues| S
  API -->|drops, catches| DR
  S --> GW --> LM
```

Nx build graph: the web and Expo apps depend on `@pokedex/core`, and the
desktop shell depends on the web app and on search-rs. The API and the
Python and Rust services are separate services. ESLint and
`scripts/workspace.test.mjs` enforce the project boundaries. The full graph
and the rules are in [docs/development.md](docs/development.md#monorepo-nx);
`pnpm graph` opens it in the browser. Why it is built this way: the
[architecture decision records](docs/adr/README.md).

## Why this shape, not simpler

A Pokédex does not need four backends. Each one is here because it
answers a question this project set out to measure, and each has a
simpler fallback, written down below. The [architecture decision
records](docs/adr/README.md) hold the full trade-offs.

| Piece                                 | Why it exists                                                                                                                                                                                                                                           | The simpler option, and why not (yet)                                                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **pokedex-api** (NestJS, GraphQL)     | One door for three clients: it caches PokéAPI, caps the cost of each query, relays streamed answers and holds per-client limits. ([ADR 0007](docs/adr/0007-one-graphql-gateway.md))                                                                     | Clients call PokéAPI and the search service directly. Then the web, Expo and desktop apps would each repeat the cache, the limits and the retry rules.                                  |
| **services/search** (Python, FastAPI) | Retrieval, the grounding check, the agent and the evals. Python is where the model libraries and the eval tooling are. ([ADR 0001](docs/adr/0001-python-reference-rust-parity.md), [0004](docs/adr/0004-local-models-via-openai-compatible-gateway.md)) | Search inside the Node gateway. It would work for BM25 alone, but every model, eval and fine-tuning step would need a second ecosystem.                                                 |
| **services/search-rs** (Rust, axum)   | A measurement, not a second product: the same retrieval, held to the same top 10 on all 142 questions. The plan gave it a fixed 5-day budget and a narrow scope (retrieval only; no model gateway). The desktop app embeds it to answer offline, with the decision model ported so it decides offline too. | Drop it. The service of record stays Python either way; the port shows what moving the hot path would buy (table below) and what it costs: two code bases, kept equal by a parity test. |
| **services/drops-rs** (Rust)          | Location and catch rules for Drops nearby. Spawns are deterministic per place and time window, so the rules sit in one small service with their own tests.                                                                                              | Fold it into the API. This is the weakest case for a separate service: it is small, and if it stays small, merging it is the simpler choice.                                            |

Not built, on purpose: no vector database (1,025 entries fit in memory and
index in about 5 ms), no message queue, no Kubernetes, no user accounts. The
hosted model is wired in but never called: a run costs money, so it needs
the owner's go-ahead.

## Results

On 21 December 2026, [`35b90d6`](https://github.com/YeCatherine/pokedex/commit/35b90d6f9ca48aacca8635668aec767431c6462b)
passed all seven workspace test targets with the Nx cache disabled. These
runs used offline fixtures on Apple silicon, without a language model.

| Check                      | Result                                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Retrieval on 142 questions | Recall@5 **0.968**, mean reciprocal rank **0.970**. Both exceeded the [0.95 thresholds](services/search/evals/thresholds.json).                                   |
| Rules planner on 30 tasks  | **30/30 passed**, including 22 answers and 8 correct refusals. Latency p50 1.08 ms, p95 2.57 ms ([agent-rules.md](services/search/evals/results/agent-rules.md)). |
| Unit and service tests     | **986 passed** across web (405), API (227), Python search (213), shared core (77), mobile (48), Rust search (7) and Rust drops (9).                               |

[Reproduce the results](#run-the-tests-and-benchmarks) or see the
[coverage requirements and browser suites](docs/testing.md).

The earlier Playwright run used the source now at
[`8326e2e`](https://github.com/YeCatherine/pokedex/commit/8326e2e21d1634e9867de4dbb456c315726dc422).
It passed 244 offline tests (4 skipped), 79 API tests (1 skipped), 14 nearby
tests, 24 Compare remote tests and 14 visual checks. It predates the Pages demo.

### Gateway load test and SLOs

The [objectives and their reasons](docs/slo.md) cover the `list` and `search`
queries. On 21 December 2026 a zero-dependency load generator
(`pnpm load:graphql`, source in [scripts/load](scripts/load)) ran against the
compose stack at `http://127.0.0.1:8080/graphql`, on an Apple M3 Max that was
also busy (1-minute load average between 5.84 and 9.73 across the two runs on that stack).
All figures come from the committed files in
[scripts/load/results](scripts/load/results).

| Run                                                 | Result                                                                                                               | Source                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Paced at 1.5 req/s for 180 s (270 requests)         | list p95 **10.5 ms** and search p95 **18.0 ms** (objectives 150 and 300 ms); 0 failed, 0 refused                     | [compose-paced.md](scripts/load/results/2026-12-21-compose-paced.md)             |
| One client at 16 workers for 15 s (22,288 requests) | 120 served, 22,168 refused with 429, 0 failed; refusals p95 **81.8 ms** (objective 100 ms)                           | [compose-overload.md](scripts/load/results/2026-12-21-compose-overload.md)       |
| Gateway alone, list only, limits raised, 20 s       | 3,065 req/s, p95 5.5 ms, 0 failed; a host process on fixtures with search off, so not comparable with the rows above | [local-capacity-list.md](scripts/load/results/2026-12-21-local-capacity-list.md) |

The compose stack limits each client to 120 requests a minute, so one machine
cannot measure its throughput; the paced run stays inside the limit and the
overload run checks the limiter. The catalogue has 30 invented species, the
load generator shared the host with the containers, and peak container CPU was
not measured. Details and caveats are in [docs/slo.md](docs/slo.md).

### Models compared on the same 142 questions

Run on 22 December 2026 on an Apple silicon Mac (14 cores, 36 GB), one query
at a time after a warm-up, load average 9 at the start and 22 at the end.
Full table, with tokens and the hosted row: [providers.md](services/search/evals/results/providers.md).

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

### Python vs Rust, same retrieval

Run on 22 December 2026, same machine, load average about 4. Full table:
[rust-vs-python.md](services/search/evals/results/rust-vs-python.md).

|                                 | Python (FastAPI) | Rust (axum)                               |
| ------------------------------- | ---------------- | ----------------------------------------- |
| recall@5 / MRR                  | 0.968 / 0.970    | 0.968 / 0.970 (same top 10 on 142 of 142) |
| in-process p50 / p99 ms         | 0.55 / 0.85      | 0.031 / 0.076                             |
| HTTP p50 / p99 ms               | 1.69 / 2.41      | 0.29 / 0.55                               |
| throughput, req/s (median of 3) | 987              | 5,019                                     |
| server memory MB                | 201.7            | 9.4                                       |

What it shows: Rust is about 5× the throughput at a twentieth of the
memory, but Python answers in under 2.5 ms at p99 already. At this
catalogue's size Python stays the service of record; the port pays off on
the desktop, where it runs in-process with no Python at all.

[Feature measurements](docs/features.md) also cover earlier Lighthouse
runs (1.0 for accessibility and best practices).

## Run it

### Try it

Start in the repository root. The project pins Node 24.14.1 and pnpm 10.33.0.
Install [nvm](https://github.com/nvm-sh/nvm),
[uv](https://docs.astral.sh/uv/) and [Rust with Cargo](https://rustup.rs/).
The first run needs internet access to download dependencies; `pnpm dev`
reads the real catalogue from PokéAPI.

```bash
nvm install
nvm use
corepack enable pnpm
pnpm install --frozen-lockfile
pnpm dev --no-llm
```

Open [the app](http://localhost:5201/pokedex/), press **Ctrl+K** or **⌘K**,
choose **Ask** and try “lightning mouse-like creature”. Answers come from
catalogue facts. You should see Pawmi, Pawmo, Pichu, Raichu and Pikachu.
The [GraphQL gateway](http://127.0.0.1:5204/graphql) runs alongside the app.

Press **Ctrl+C** to stop the stack. With no network, `pnpm dev:offline` runs
the same stack on the small test catalogue the automated tests use. Both commands use the local
`qwen3:1.7b` model if Ollama already has it. For a container setup, see
[Docker Compose](deploy/README.md).

### Run the tests and benchmarks

After the root install, install the Expo app's dependencies separately.
Mobile has its own npm lockfile and participates in the workspace tests.

```bash
(cd mobile && npm ci)
pnpm test --skip-nx-cache --output-style=static
```

Run the two offline benchmarks from the repository root. They use the
[142 search questions](services/search/evals/queries.jsonl) and
[30 agent tasks](services/search/evals/agent_tasks.jsonl).

```bash
(cd services/search && uv run python -m pokedex_search.evals)
(cd services/search && uv run python -m pokedex_search.agent.evals --no-write)
```

## Docs

| You want                                        | Read                                                                                          |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Every feature and its measurements              | [docs/features.md](docs/features.md)                                                          |
| Set up, run, build-time settings, source layout | [docs/development.md](docs/development.md)                                                    |
| Tests, coverage gates, browser suites, budgets  | [docs/testing.md](docs/testing.md)                                                            |
| Latency and error objectives, the load test     | [docs/slo.md](docs/slo.md)                                                                    |
| The Expo app and its Maestro flows              | [docs/mobile.md](docs/mobile.md)                                                              |
| The desktop app                                 | [desktop/README.md](desktop/README.md)                                                        |
| Run the stack on one host and operate it        | [deploy/README.md](deploy/README.md), [docs/runbook.md](docs/runbook.md)                      |
| Search a customer's own catalogue               | [docs/custom-catalogue.md](docs/custom-catalogue.md)                                          |
| Search, the model gateway and agents            | [services/search/README.md](services/search/README.md)                                        |
| Read and rerun the evals                        | [services/search/evals/README.md](services/search/evals/README.md)                            |
| The gateway's limits, health and errors         | [packages/pokedex-api/README.md](packages/pokedex-api/README.md)                              |
| Release and rollback of the web app             | [docs/rollback.md](docs/rollback.md)                                                          |
| Why each architecture decision was taken        | [docs/adr/README.md](docs/adr/README.md), [docs/architecture](docs/architecture/decisions.md) |
| Which package is canonical and why              | [docs/architecture/packages-audit.md](docs/architecture/packages-audit.md)                    |
| Working in this repo (people and AI agents)     | [AGENTS.md](AGENTS.md), [CONTRIBUTING.md](CONTRIBUTING.md), [docs/pnpm.md](docs/pnpm.md)      |
| What changed                                    | [CHANGELOG.md](CHANGELOG.md)                                                                  |

## Known limitations

- **No physical devices.** The Expo app was verified on the iOS simulator
  and the Android emulator only. For Android that means the emulator, never
  a phone.
- **No live hosted LLM calls.** The hosted model is wired in and priced but
  has never been called. Every model number comes from local models on a
  laptop, often under heavy load, so the latencies are pessimistic.
- **Docker.** The Compose stack was verified with `docker compose up` on
  OrbStack using the source now at [`6f84c66`](https://github.com/YeCatherine/pokedex/commit/6f84c66f6e9a30ecc0309065b4aefef2c8f522d4).
  Later commits were checked with `docker build` of
  the web image and `deploy/compose.test.mjs`, not with another full stack
  run.
- **GitHub Pages.** The Pages workflow (`.github/workflows/pages.yml`)
  checks the demo on the offline fixtures
  (`pnpm --filter @monorepo/pokemon-app run build:pages-demo`), then deploys
  the live build on real Pokémon (`build:pages-demo:live`). It has not run on
  GitHub; its steps were run locally.
- **Desktop.** macOS arm64 only, unsigned: no notarised build (needs an
  Apple developer account) and no Windows or Linux build tried. It decides
  offline when a question is worth a model call, but re-ranks only when a
  model runs on the same machine (Ollama by default); otherwise describe
  questions keep the retrieval order, with a note.
- **Small local model.** `qwen3:1.7b` fails the grounding check on 6–9% of
  answers, which are then replaced by facts answers. As an agent planner it
  passes 24 of 30 tasks, so the rules planner stays the default.
- **Your data** lives in one process's memory: a restart or a second replica
  loses it.

---

Pokémon and Pokémon character names are trademarks of Nintendo, Game Freak and
The Pokémon Company. This is a fan project, not affiliated with them; Pokémon
data and images in the live demo come from [PokéAPI](https://pokeapi.co) at
run time and are not stored in this repository.
