# Pokédex: AI search on web, phone and desktop

[Watch the demo](docs/demo/pokedex-tour.mp4)

Pokédex is an app for finding and exploring all 1,025 Pokémon by asking in
plain words, such as "lightning mouse-like creature". It runs on the web, on
phones and on the desktop. The answers come from AI search over the catalogue
and a language model that runs on your own machine. The model may cite only
creatures the search found, and an answer that fails that check is replaced by
plain facts.

![Real Pokémon tour: Explore, Describe, Pikachu, starter comparison, Collection and light theme](docs/demo/pokedex-tour.gif)

## Contents

- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [What is in it](#what-is-in-it)
- [Screens](#screens)
- [Results](#results)
- [Run it](#run-it): [try it](#try-it), [tests and benchmarks](#run-the-tests-and-benchmarks)
- [Docs](#docs)
- [Known limitations](#known-limitations)

## Tech stack

| Part | Built with |
| --- | --- |
| Web app (PWA) | React 19, TypeScript, Vite, Module Federation, Workbox, Leaflet, the Forma design system |
| Phone app | Expo 58, React Native 0.88, Expo Router; Rust search and Apple Vision text recognition as native modules on iOS |
| Desktop app | Tauri 2, with the Rust search built in |
| API gateway | NestJS 12, GraphQL and REST, server-sent events |
| Search and AI | Python 3.12, FastAPI; BM25 and vectors fused with RRF, answers grounded in the results (RAG), a bounded agent |
| Rust services | axum and tokio; UniFFI for the phone module |
| Models | Local: Ollama, llama.cpp or vLLM. In the browser: Transformers.js (text and CLIP), Tesseract.js. A hosted model is wired in but never called |
| AI tools | An MCP server with five read-only tools |
| Observability | OpenTelemetry, Tempo, Prometheus, Grafana |
| Monorepo and tests | Nx, pnpm, Vitest, Jest, Playwright, pytest, cargo test |

## Architecture

Three apps share one TypeScript package for search rules and typed GraphQL.
They talk to one gateway, which calls the search and location services. The
search service calls the language models. The desktop and iOS apps can also
search offline with the Rust port.

![Architecture: the web, phone and desktop apps and the MCP server share @pokedex/core and call the pokedex-api gateway, which calls PokéAPI, the Python search service and the Rust drops service. The search service calls local models. Rust search, browser models and Apple Vision run on the device.](docs/architecture/architecture.png)

<details>
<summary>The same as a detailed diagram, with folder names</summary>

```mermaid
flowchart LR
  subgraph Clients
    W["Web app / PWA<br/>packages/pokedex"]
    M["Expo app<br/>mobile/"]
    D["Desktop app<br/>Tauri, desktop/"]
  end
  Core["@pokedex/core<br/>search rules, typed GraphQL,<br/>stream reducers"]
  TB["In-browser models<br/>Transformers.js, Tesseract.js, opt-in"]
  MCP["pokedex-mcp<br/>5 read-only tools for AI clients"]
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
  M -->|offline search, iOS| RS
  MCP -->|GraphQL| API
  D -->|embeds the web build| W
  D -->|offline Ask| RS
  API -->|budgeted reads| PA
  API -->|search, ask, agent, catalogues| S
  API -->|drops, catches| DR
  S --> GW --> LM
```

</details>

Nx build graph: the web and Expo apps depend on `@pokedex/core`, and the
desktop shell depends on the web app and on search-rs. The API and the
Python and Rust services are separate services. ESLint and
`scripts/workspace.test.mjs` enforce the project boundaries. The full graph
and the rules are in [docs/development.md](docs/development.md#monorepo-nx);
`pnpm graph` opens it in the browser. Why it is built this way: the
[architecture decision records](docs/adr/README.md).

Why four backends and not one, and what was left out on purpose:
[why this shape, not simpler](docs/architecture/why-this-shape.md).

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
- **Camera:** find a Pokémon from a photo, or read the name on a trading card.
  In the browser it works offline and no photo leaves the device; the iOS app
  reads cards.
- **MCP server:** Claude, Cursor or a local model can search the catalogue
  through [five read-only tools](packages/pokedex-mcp/README.md).
- **Drops nearby:** creatures appear in map cells around you on an
  OpenStreetMap map, and the server checks every catch.
- **Ops:** latency per stage, fallback and grounded rates, errors, tokens and
  cost per request. OpenTelemetry traces run from the gateway to the model.

Each feature in detail, with its dated measurements:
[docs/features.md](docs/features.md).

## Screens

The [recorded tour](docs/testing.md#recording-the-demo) uses real Pokémon from [PokéAPI](https://pokeapi.co). Run `pnpm dev` to try the full stack, including Ask, the agent and nearby drops.

**Mobile web**

| Explore | Describe | Details | Compare |
| --- | --- | --- | --- |
| <img src="docs/demo/live-phone-explore.png" width="180" alt="Explore the Pokémon catalogue on a phone"> | <img src="docs/demo/live-phone-describe.png" width="180" alt="Search results for yellow mouse"> | <img src="docs/demo/live-phone-detail.png" width="180" alt="Charizard with Fire and Flying types"> | <img src="docs/demo/live-phone-compare.png" width="180" alt="Compare Bulbasaur, Charmander and Squirtle"> |

![The guided tour shows how to open a Pokémon card and add it to your collection](docs/demo/live-guided-tour.png)

## Results

Each number comes from a committed run; conditions, dates and sources are in
[docs/results.md](docs/results.md).

| What | Result |
| --- | --- |
| Search quality, 142 questions on the 30-creature test catalogue | right creature in the top 5: recall@5 **0.968**, mean reciprocal rank **0.970** |
| Search time over all 1,025 Pokémon, in-process | **24 ms** at p50, 37 ms at p99 ([source](services/search/evals/results/catalogue-size.md)) |
| Answers from the local `qwen3:1.7b` model | **93%** pass the grounding check; the rest are replaced by plain facts |
| Agent planner by rules, 30 tasks | **30 of 30** passed, with 8 correct refusals |
| Python and Rust search on the test catalogue | same top 10 on **142 of 142** questions; Rust serves about 5× the requests |
| MCP tool choice by `qwen3:1.7b`, 120 prompts | right tool in **73%** ([source](packages/pokedex-mcp/evals/results.md)) |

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
| Test, model and load-test results | [docs/results.md](docs/results.md) |
| Why there are four backends | [docs/architecture/why-this-shape.md](docs/architecture/why-this-shape.md) |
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
run time. The screenshots and recording above show the app using that data.
