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

All numbers were measured at commit `2234d67` (2026-12-21) on an
Apple-silicon laptop, offline, without a model:

| Area                                   | Result                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Unit and service tests (`pnpm test`)   | web 361, API 227, Python 197, core 77, mobile 48, Rust 16 (search-rs 7, drops-rs 9): all pass          |
| Browser tests (Playwright)             | offline suite 244 (4 skipped), through the API 79 (1 skipped), nearby 14, Compare remote 24, visual 14 |
| Retrieval eval, 142 questions          | recall@5 0.968, MRR 0.970 with no model (gate 0.95 / 0.95)                                             |
| Agent eval, 30 tasks                   | rules planner 30/30, p50 0.57 ms; 8/8 off-topic and unsafe questions refused                           |
| Coverage gates (stmts/branch/fn/lines) | web 92/85/88/92 · API 98/85/97/98 · core 97/93/95/97 · mobile 15/81/58/15 · Python lines 85            |

Earlier measurements with local models, kept with their dates in
[docs/features.md](docs/features.md):

- A local re-ranker raises retrieval to recall@5 0.983 and MRR 0.987.
- `qwen3:1.7b` kept 133 of 142 answers; the other 9 were replaced by the facts answer.
- The Rust port returns the same top 10 as Python on all 142 questions and runs about 17× faster in-process.
- Lighthouse scored 1.0 for both accessibility and best practices.

## Run it

Needs Node 24.14.1 (`.nvmrc`), [uv](https://docs.astral.sh/uv/) and a Rust
toolchain. Ollama with `qwen3:1.7b` is optional; without it, answers are
written from catalogue facts.

```bash
nvm use && corepack enable pnpm
pnpm install --frozen-lockfile
pnpm dev:offline          # every service + the web app on 30 invented creatures; opens the app and Ops
pnpm dev                  # the same on real PokeAPI data
pnpm test                 # every test target: TypeScript, Python and Rust
```

The app opens at http://localhost:5201/pokedex/ and the GraphQL gateway at
http://127.0.0.1:5204/graphql. To run the whole stack on one host instead,
use Docker Compose ([deploy/README.md](deploy/README.md)).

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
  OrbStack at `991cd1e`. Later commits were checked with `docker build` of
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
