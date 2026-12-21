**Live demo:** [yecatherine.github.io/pokedex-monorepo](https://yecatherine.github.io/pokedex-monorepo/)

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
location service. One Nx monorepo builds and tests all of it, and everything
runs offline on fixture data.

![Product tour: Explore, Ask, Describe it, Detail, Compare, Drops nearby, Collection, light theme](docs/demo/pokedex-tour.gif)

| Ask: grounded answer                                                                                                                                     | Describe it: search by looks                                                                                                | Drops nearby (Rust service)                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/02-ask.png" width="300" alt="Ask page: lightning mouse-like creature understood as type spark, a grounded answer and three matches"> | <img src="docs/demo/03-describe.png" width="300" alt="Describe it page with on-device matches and the optional model card"> | <img src="docs/demo/06-nearby.png" width="300" alt="Drops nearby: creatures within walking distance with direction and time left"> |

| Phone web                                                                    | Phone web                                                            | iOS app (simulator)                                                                                          | Android app (emulator)                                                                                                  |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/phone-explore.png" width="180" alt="Explore on a phone"> | <img src="docs/demo/phone-ask.png" width="180" alt="Ask on a phone"> | <img src="docs/demo/native-ios-list.png" width="180" alt="Expo app on the iOS simulator: list with sprites"> | <img src="docs/demo/native-android-detail.png" width="180" alt="Expo app on the Android emulator: detail with artwork"> |

![The live demo's guided tour: the Smart search step, spotlit, in the dark theme](docs/demo/pages-demo-tour.png)

[MP4 version of the tour](docs/demo/pokedex-tour.mp4) · more stills in [docs/demo](docs/demo) · the tour is a Playwright script ([testing.md](docs/testing.md#recording-the-demo))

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

## Results

On 21 December 2026, [`35b90d6`](https://github.com/YeCatherine/pokedex-monorepo/commit/35b90d6f9ca48aacca8635668aec767431c6462b)
passed all seven workspace test targets with the Nx cache disabled. These
runs used offline fixtures on Apple silicon, without a language model.

| Check                      | Result                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Retrieval on 142 questions | Recall@5 **0.968**, mean reciprocal rank **0.970**. Both exceeded the [0.95 thresholds](services/search/evals/thresholds.json).     |
| Rules planner on 30 tasks  | **30/30 passed**, including 22 answers and 8 correct refusals. Median latency was 0.60 ms.                                          |
| Unit and service tests     | **986 passed** across web (405), API (227), Python search (213), shared core (77), mobile (48), Rust search (7) and Rust drops (9). |

[Reproduce the results](#run-the-tests-and-benchmarks) or see the
[coverage requirements and browser suites](docs/testing.md).

The earlier Playwright run used the source now at
[`8326e2e`](https://github.com/YeCatherine/pokedex-monorepo/commit/8326e2e21d1634e9867de4dbb456c315726dc422).
It passed 244 offline tests (4 skipped), 79 API tests (1 skipped), 14 nearby
tests, 24 Compare remote tests and 14 visual checks. It predates the Pages demo.

[Feature measurements](docs/features.md) also cover earlier local-model,
Rust and Lighthouse runs.

- A local re-ranker raises retrieval to recall@5 0.983 and MRR 0.987.
- `qwen3:1.7b` kept 133 of 142 answers; the other 9 were replaced by the facts answer.
- The Rust port returns the same top 10 as Python on all 142 questions and runs about 17× faster in-process.
- Lighthouse scored 1.0 for both accessibility and best practices.

## Run it

### Try the offline catalogue

Start in the repository root. The project pins Node 24.14.1 and pnpm 10.33.0.
Install [nvm](https://github.com/nvm-sh/nvm),
[uv](https://docs.astral.sh/uv/) and [Rust with Cargo](https://rustup.rs/).
The first run needs internet access to download dependencies. The catalogue
itself runs locally with 30 invented creatures.

```bash
nvm install
nvm use
corepack enable pnpm
pnpm install --frozen-lockfile
pnpm dev:offline --no-llm
```

Open [the app](http://localhost:5201/pokedex/), press **Ctrl+K** or **⌘K**,
choose **Ask** and try “fast water creatures”. Answers come from catalogue
facts. You should see Ripplet, Reefray and Glimmerfin.
The [GraphQL gateway](http://127.0.0.1:5204/graphql) runs alongside the app.

Press **Ctrl+C** to stop the stack. Use `pnpm dev` for live PokéAPI data or
`pnpm dev:offline` to keep the fixture catalogue. Both commands use the local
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
  OrbStack using the source now at [`6f84c66`](https://github.com/YeCatherine/pokedex-monorepo/commit/6f84c66f6e9a30ecc0309065b4aefef2c8f522d4).
  Later commits were checked with `docker build` of
  the web image and `deploy/compose.test.mjs`, not with another full stack
  run.
- **GitHub Pages.** The Pages workflow (`.github/workflows/pages.yml`)
  checks the demo on the offline fixtures
  (`pnpm --filter @monorepo/pokemon-app run build:pages-demo`), then deploys
  the live build on real Pokémon (`build:pages-demo:live`). It has not run on
  GitHub; its steps were run locally.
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
