# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The project does not
publish versioned releases yet, so all current work sits under Unreleased.

## [Unreleased]

The platform work on `feat/pokedex-platform`: the 2022 template workspace
becomes a Pokédex product with web, mobile and desktop clients, a GraphQL
gateway, search services in Python and Rust, and one Nx monorepo around them.

### Added

#### Search, RAG and evals

- Python search service (`services/search`) with hybrid retrieval (BM25,
  vectors, reciprocal rank fusion), refine, facets and grounded answers.
- Search by looks (fuzzy tier and visual index), by type ("lightning mouse"
  finds Pikachu), and written answers grounded in the visual index.
- Answers streamed as server-sent events; agent mode with a bounded tool loop
  over the catalogue.
- Bring-your-own catalogue: upload, filters and grounded answers, held per
  client namespace (4 catalogues per client, 16 per process).
- `pnpm dev` answers about the real 1025 species; offline mode keeps the
  fixture catalogue.
- Evals: 142 eval cases, one provider report for retrieval and answers
  (recall@5, MRR, grounded rate, latency, cost), and a gate on
  `evals/thresholds.json`. The hashing baseline scores recall@5 0.968.
- Fine-tuning data for the re-ranker and an Unsloth recipe (not run).

#### Model gateway

- One embedder contract and an OpenAI-compatible client for Ollama,
  llama.cpp and vLLM, compared on the same evals.
- A decision model that routes only descriptive questions to an LLM re-ranker.
- In-browser model provider through Transformers.js, opt-in in the PWA.
- One OpenTelemetry GenAI telemetry schema for every model call, with latency
  and cost; a model call stops at its deadline.

#### API (`packages/pokedex-api`)

- NestJS gateway with a PokeAPI REST adapter, a typed GraphQL catalog and
  detail endpoint, a bounded DataLoader, and query depth and cost limits.
- Stale copies served when the upstream fails; one `{ code, message }` error
  shape on every route.
- Natural-language search proxied with trace context; relays for streamed
  answers, the agent stream and catalogue uploads.
- Readiness of the services behind the gateway, `GET /ops/summary`, and
  per-client catalogues and rate limits behind a proxy (ADR 0011). Ops allows
  120 reads a minute and every 429 says when to retry.

#### Web (`packages/pokedex`)

- Vite build and Vitest unit tests in place of Create React App.
- Catalog and detail through typed GraphQL queries, stat tables, an evolution
  explorer, Compare for up to three creatures (also as a federated remote
  behind a versioned contract), and a collection store that never duplicates
  or drops entries.
- Installable PWA with offline collection browsing and cache upgrades.
- Camera page: photo search with CLIP and a trading-card reader with
  Tesseract.js, both opt-in, on the device and offline after install, with
  committed evals.
- Pages: Ask (streamed answer with Stop), smart faceted search on Explore,
  Your data (upload a catalogue and ask it), Ops (latency, fallbacks, errors,
  cost; can be built out with `OPS=0`), and Drops nearby on an OpenStreetMap
  map with place search.

#### Mobile (`mobile/`)

- Expo app for iOS and Android with an offline collection, Ask with
  streaming and Stop, smart search, settings, Drops nearby with an OSM map,
  and creature pictures.
- Maestro flow for Drops nearby; ESLint for the Expo app.

#### Desktop (`desktop/`)

- Tauri 2 app that wraps the web build and answers Ask offline with the Rust
  search engine compiled in.
- The decision model, ported to Rust and held to Python's call on all 142
  eval questions, decides offline when a question is worth a model call; a
  model on the same machine (Ollama by default) then re-ranks, and every
  failure keeps the retrieval order with a note on the first match.

#### Rust services

- `services/search-rs`: axum port of the retrieval path, kept equal to Python
  by a parity test over all 142 eval questions, with OpenTelemetry spans.
- `services/drops-rs`: deterministic spawn service with server-side catch
  rules and OpenTelemetry spans without coordinates.

#### Forma

- Forma theme tokens with a dark/light switch; the UI renders from the
  vendored Forma artifact, now one Forma 0.2.0 release for web and React
  Native.

#### Nx monorepo

- pnpm workspace (from Yarn) with shared `@pokedex/core` for platform-free
  logic used by web and mobile.
- Nx 24.1.1 runs every project, including the Expo app, the Tauri shell and
  the Python and Rust services. build, lint, typecheck, test and evals are
  cached; `pnpm affected` runs only what changed; Nx Cloud is off.
- Every project is tagged `type:*` and `platform:*`, and
  `scripts/workspace.test.mjs` enforces the boundaries.
- `pnpm dev`, `pnpm dev:offline` and `pnpm start` run every service with a
  live terminal panel.
- Toolchain on Node 24 (versions under Changed).
- `@nx/enforce-module-boundaries` in the ESLint configs of the web app, the
  API, `@pokedex/core` (which gets its own ESLint config) and the Expo app,
  with the same tag rules as `scripts/workspace.test.mjs`.

#### Deploy and compose

- One-command Docker Compose stack (web, api, search, drops, catalogue) with
  health-gated start, non-root images, read-only file systems, an optional
  local-LLM profile, and an operations runbook (`docs/runbook.md`).
- GitHub Pages deploy from `main` with a rehearsed rollback. All workflows run
  only when started by hand.

#### Observability

- OpenTelemetry tracing across search, search-rs and drops-rs, trace context
  carried through the gateway.
- Ops metrics window in search (`GET /metrics/summary`) and the Ops page.
- Lighthouse budgets on the fixture build.

#### Accessibility

- Visible focus, sized images, no sideways scroll, and an Ops auto-refresh
  state that does not rely on colour alone.
- axe (WCAG 2.2 A/AA) checks, including German and Japanese Explore, Ops and
  Your data.

#### Internationalisation

- UI languages with native names, a saved choice and translated creature and
  type names; every web page is translated into 8 languages.
- A lint rule rejects bare JSX text in every feature folder.

#### Testing

- Offline Playwright suite with synthetic fixtures, a cross-browser and
  cross-width matrix (including Firefox), visual regression for the main
  screens, and adapter suites that run the app through the API.
- Coverage gates at the measured level, rounded down, in every test target:
  web 92/85/88/92, API 98/85/97/98, `@pokedex/core` 97/93/95/97, Expo app
  15/81/58/15 (statements/branches/functions/lines) and Python lines 85
  (pytest-cov). CI runs the web unit tests through the gate.
- `pnpm check:scripts` also checks every `pnpm` command in `docs/`.
- Gateway load test (`pnpm load:graphql`, `scripts/load`): a dependency-free
  generator, latency and error objectives for the list and search queries in
  `docs/slo.md`, and the first results in `scripts/load/results/`.

### Changed

- TypeScript 6.0.3 in every TypeScript project (typedoc 0.28, ts-jest 29.4);
  the web app targets ES2020 with `moduleResolution: bundler`.
- React 19.3.0 in the web app, the same React as the Expo app (`createRoot`,
  React Testing Library 16, react-leaflet 5).
- The API on NestJS 12 and Express 5. Nest 12 is ES modules only: the API
  stays CommonJS and loads it through Node 24's `require(esm)`; Jest 30 runs
  with `--experimental-vm-modules`.
- axios 1.22.0 in the web app and the API.
- Strict type checking in the web app.
- Web build settings are named `VITE_*` (they were `REACT_APP_*` from Create
  React App) in the Vite configs, the app, the e2e builds, `scripts/dev.mjs`,
  `scripts/stack.mjs`, the web Dockerfile, the CSP script, the desktop build
  and the Pages workflow.
- Web sources moved from `Components/`, `Services/` and `Hooks/` into
  `src/features/<feature>/` and `src/shared/` (`layout`, `ui`, `hooks`,
  `data`), with `git mv` so history follows.
- README is a short landing page; the reference material moved to
  `docs/features.md`, `docs/development.md`, `docs/testing.md` and
  `docs/mobile.md`.

### Deprecated

- `REACT_APP_*` build settings: still read for one release when the
  `VITE_*` name is not set (the build warns, and `VITE_` wins when both are
  set); they stop working in the release after.

### Removed

- Template packages from the 2022 workspace: `components`, `form`,
  `typescript-mvc`, `storybook`, `pokedex-graphql` and the `pokedex-rest`
  example.
- The stock Cypress example suite (kitchen-sink specs against
  example.cypress.io and one stale CRA-era spec), covered by the Playwright
  specs.
- Lerna 5 and Nx 14.7.5 (`lerna.json`), replaced by Nx 24; Yarn and
  `yarn.lock`, replaced by pnpm; unused root eslint 8, axios and concurrently.
- react-helmet, enzyme and react-testing-library from the web app.
- The unused Cypress download switch (`CYPRESS_INSTALL_BINARY`) in the
  Dockerfiles.

### Fixed

- Compare's species picker shows the active row in the same render that
  names it, instead of one animation frame later.
