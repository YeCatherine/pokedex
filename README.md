# Pokédex: AI search on web, phone and desktop

See [AI development](AGENTS.md) and [pnpm setup and rollback](docs/pnpm.md).

![Product tour: Explore, Ask, Describe it, Detail, Compare, Drops nearby, Collection, light theme](docs/demo/pokedex-tour.gif)

A catalogue app built as a small product platform: a React + TypeScript PWA,
an Expo React Native app and a Tauri desktop app share one domain package
and the Forma design system; a NestJS GraphQL gateway sits in front of a
Python search service (hybrid retrieval, a decision model, grounded answers,
local models) and two Rust services (search parity port, location drops).
Everything above runs offline on fixture data.

The tour is code, not a screen capture: [`e2e/demo/tour.spec.ts`](packages/pokedex/e2e/demo/tour.spec.ts)
drives the real local stack, and each step's expectations must pass before
it is recorded. Re-record after any change:

```bash
pnpm --filter @monorepo/pokemon-app run demo:record   # needs uv, cargo and ffmpeg; writes docs/demo/
```

[MP4 version (0.4 MiB)](docs/demo/pokedex-tour.mp4) · stills in [docs/demo](docs/demo)

| Ask: smart search                                                                                                                                        | Describe it: search by looks                                                                                                | Drops nearby (Rust service)                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/02-ask.png" width="300" alt="Ask page: lightning mouse-like creature understood as type spark, a grounded answer and three matches"> | <img src="docs/demo/03-describe.png" width="300" alt="Describe it page with on-device matches and the optional model card"> | <img src="docs/demo/06-nearby.png" width="300" alt="Drops nearby: creatures within walking distance with direction and time left"> |

| Phone web                                                                    | Phone web                                                            | iOS app (simulator)                                                                                          | Android app (emulator)                                                                                                  |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/phone-explore.png" width="180" alt="Explore on a phone"> | <img src="docs/demo/phone-ask.png" width="180" alt="Ask on a phone"> | <img src="docs/demo/native-ios-list.png" width="180" alt="Expo app on the iOS simulator: list with sprites"> | <img src="docs/demo/native-android-detail.png" width="180" alt="Expo app on the Android emulator: detail with artwork"> |

Native screenshots come from the Maestro flows on the iOS simulator and the
Android emulator, not from physical devices.

Which Pokédex package is canonical, and what works in each package: [docs/architecture/packages-audit.md](docs/architecture/packages-audit.md).

## Start here

```bash
pnpm install --frozen-lockfile
pnpm dev            # real data (PokeAPI): every service + the web app, opens the app and the Ops dashboard
pnpm dev:offline    # the same on 30 invented fixture creatures, no network needed
pnpm start          # production build of the web app on the same services
```

A terminal panel (React for the command line, [Ink](https://github.com/vadimdemedes/ink))
shows each service with its state and URL while it starts. Once every row is
✔ the browser opens the app and the Ops dashboard; keys `a` app, `o` Ops
dashboard, `g` GraphQL, `l` logs, `q` quit. Service output goes to
`.stack/logs/`; `--plain` prints lines instead (CI, pipes). When Ollama
has `qwen3:1.7b` the answers are written by that local model, otherwise from
catalogue facts.

| URL                               | What                                                |
| --------------------------------- | --------------------------------------------------- |
| http://localhost:5201/pokedex/    | the app (`pnpm start`: port 5200)                   |
| http://localhost:5201/pokedex/ops | Ops dashboard: latency, fallbacks, cost per request |
| http://127.0.0.1:5204/graphql     | GraphQL gateway                                     |

## Pokédex in one page

**Problem.** A catalogue app that people keep on their phone has to stay
usable on a bad network, keep what they collected through every release
(including a rollback), and stay polite to the free public API it reads.

**Architecture.**

```mermaid
flowchart LR
  subgraph Clients
    W["Web app / PWA<br/>packages/pokedex<br/>Explore, Ask, Describe, Nearby"]
    M["React Native app (Expo)<br/>mobile/<br/>Ask, Nearby, Compare, Collection"]
    D["Desktop app (Tauri)<br/>desktop/"]
    C["Compare remote<br/>module federation"]
    TB["In-browser model<br/>Transformers.js (opt-in, offline)"]
  end
  Core["@pokedex/core<br/>rules, Ask filter edits,<br/>typed GraphQL client"]
  API["pokedex-api (NestJS)<br/>REST + GraphQL gateway<br/>cache, read budgets, traceparent<br/>/health/ready probes search + drops"]
  PA[("PokeAPI")]
  subgraph Search["services/search (Python, FastAPI)"]
    PY["parser, filters, BM25 + vectors, RRF<br/>visual index, grounded answers"]
    DM["decision model<br/>(when to call an LLM)"]
    GW["Model Gateway<br/>hashing, Ollama, llama.cpp,<br/>Transformers.js, hosted (not run)"]
  end
  RS["search-rs (Rust, axum)<br/>same answers, parity-tested"]
  DR["drops-rs (Rust, axum)<br/>H3 cells, deterministic spawns,<br/>server-side catch rules"]
  DB[("SQLite<br/>catches only")]
  OT[["OpenTelemetry trace<br/>web, API, search, drops"]]
  W --> Core
  M --> Core
  W -. optional .-> C
  W -. opt-in .-> TB
  W -->|GraphQL / REST| API
  M -->|GraphQL| API
  API -->|budgeted reads| PA
  API -->|search, describe| PY
  PY --> DM
  DM -->|descriptive questions only| GW
  API -->|dropsNearby, catchDrop| DR
  DR --> DB
  D -->|"in-process, offline"| RS
  API -.-> OT
  PY -.-> OT
  DR -.-> OT
```

`pnpm stack` starts the fixture catalogue, search, drops and the gateway in this order (see [Every service with one command](#every-service-with-one-command)).

- **Offline:** a service worker answers data network-first and artwork
  cache-first; captured species live in their own cache that browsing cannot
  evict. The collection itself is in localStorage (web) or AsyncStorage
  (native) and is never overwritten by a build that cannot read it.
- **Upstream safety:** the API rejects queries that could cost more than 201
  upstream reads, charges each client the estimated cost of every query, caps
  upstream traffic for the whole server and remembers 404s briefly.
- **Releases:** deployed by hand with `.github/workflows/pages.yml`;
  a rollback is the same workflow run on the last good commit
  ([docs/rollback.md](docs/rollback.md)), rehearsed by an e2e test.

**Results (measured in this repo).**

| Check                                                          | Result                                                                                                                       |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Unit tests                                                     | web 139, `@pokedex/core` 10, native 8, API 138 (all passing)                                                                 |
| Browser tests (Playwright, offline fixtures, production build) | 194 passing, desktop and mobile Chromium                                                                                     |
| Browser matrix                                                 | Chromium, WebKit, Firefox × 4 widths × dark/light: 24/24, three runs                                                         |
| Accessibility                                                  | axe WCAG 2.0/2.1/2.2 A and AA: 8 pages × 2 themes × desktop/mobile, plus scripted keyboard, reflow and reduced-motion checks |
| Layout stability                                               | worst CLS 0.018 across pages (mobile list was 0.21 before the fix)                                                           |
| CSS shipped                                                    | 35 kB (197 kB before Bootstrap was removed)                                                                                  |
| Native app                                                     | Maestro flows on the iOS simulator and the Android emulator (not on physical devices)                                        |

**Ask: smart search with grounded answers.** The Ask page turns a
question into a typed filter ("fast water creatures" → type water, speed
at least 75) and shows it as chips you can remove. Type pills count what
each type would give with the other filters kept, and "Refine the
filter" edits type, a minimum stat, sort order and item evolutions. Every
edit lives in the URL, so a refined search survives reload and can be
shared. Above the results (each with its small picture) sits a one-sentence
answer grounded in the top hits, with links to every creature it cites.
The search service writes it from catalogue facts, or with a local model
(Ollama qwen3:1.7b) and checks it first: citations must be hits, and
every number must come from the cited facts or the question. A model
answer that fails the check is replaced by the facts answer.

The answer streams: the matches appear first, then the model's draft as
it writes (marked as a draft, announced politely to screen readers), then
the checked answer replaces it. **Stop** (keyboard reachable) aborts the
request through the API to the model and keeps the matches. If the model
gives up, the page says so instead of leaving a gap.

| Streamed answer, live (local qwen3:1.7b, warm, 3 runs, this Mac) | Result     |
| ---------------------------------------------------------------- | ---------- |
| Matches on screen                                                | 36–122 ms  |
| First words of the draft                                         | 103–233 ms |
| Checked answer                                                   | 282–453 ms |

| Measure (142 eval questions, this Mac)                   | Result                                |
| -------------------------------------------------------- | ------------------------------------- |
| Facts answers grounded                                   | 142/142                               |
| Local model answers grounded (rest fell back to facts)   | 133/142                               |
| Local model latency p50 / p95                            | 676 / 1223 ms                         |
| Browser tests (API + Python service, desktop and mobile) | 24 for Ask, 48 adapter tests in total |

Details: [services/search/evals/results/search-rag.md](services/search/evals/results/search-rag.md).

**Describe it: find a creature by its looks, on the device.** The
Describe page searches a visual index (PokeAPI colour, shape, habitat,
genus, size and types for all 1025 species, 155 KiB) with word matching
that knows synonyms ("golden" → yellow, "lightning" → electric), typos
and comparisons ("mouse-like"), and explains every result. Types are
matched but never written into the description.
An optional in-browser model (Transformers.js, all-MiniLM-L6-v2 q8,
about 23 MB, in a Web Worker) adds ranking by meaning. Nothing downloads
until the user taps "Download model"; after that the model, its runtime
and the embeddings are cached, so it works offline, and "Remove model"
deletes all of it. The worker is not in the service worker's precache.

| Measure (Chromium, this Mac, WebAssembly)                                                                      | Result                                                                      |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Fixture evals, word match (135 queries)                                                                        | recall@1 0.88, recall@5 1.00                                                |
| First install: download, load, embed 1025 descriptions                                                         | 18.5 s                                                                      |
| Reload from cache / offline reload and a query                                                                 | 0.8 s / 1.0 s                                                               |
| Query, submit to merged results (p50 / p95)                                                                    | 63 / 78 ms                                                                  |
| Real catalogue recall@5 (20 questions), words only / words + meaning                                           | 90% / 90%                                                                   |
| Real catalogue recall@5, word match, 26 questions (20 above + 6 by type, e.g. "lightning mouse-like creature") | 24/26 browser tier, 24/26 server tier (19 and 20 before types were indexed) |

**Written answer (server RAG).** With the GraphQL API configured, "Get a
written answer" asks `describe` in pokedex-api, which calls the Python
service: BM25 + vector retrieval over the same descriptions, then a local
model (Ollama, OpenAI-compatible) answers in one or two sentences with JSON
whose citations are an enum of the retrieved names. The service checks the
answer again and drops it if it cites or names a species it was not shown;
the matches are always returned. Spans `describe.retrieve` and
`describe.generate` record tokens, never the question text.

| Measure (qwen3:1.7b via Ollama, 45 hand-written fixture queries) | Result       |
| ---------------------------------------------------------------- | ------------ |
| Answers that passed the grounding check                          | 100%         |
| Answer cites the expected species (first)                        | 93% (93%)    |
| Answer latency p50 / p95                                         | 428 / 581 ms |
| Mean tokens in / out                                             | 290 / 29     |

Details: [services/search/evals/results/describe-rag.md](services/search/evals/results/describe-rag.md).

Meaning does not raise recall on the real catalogue yet: its index holds
structured fields only (flavour texts are game text and are not committed).
Details: [services/search/evals/results/browser-model.md](services/search/evals/results/browser-model.md).

**Drops nearby (Rust service, opt-in build flag).** Creatures from the
catalogue drop in H3 map cells for 15 minutes; the Nearby page lists them
nearest first with distance and direction in words, and a Catch button
within 40 m. Spawns are a keyed hash of (seed, cell, window), so nothing
but catches is stored; the server checks range, time, travel speed and
duplicates; the player's coordinates are never stored or logged. Web flow:
browser → pokedex-api (`dropsNearby`, `catchDrop`) →
[services/drops-rs](services/drops-rs/README.md). Measured: 25 800 req/s,
p99 4 ms on `GET /drops` (one process, this laptop). Enable with
`REACT_APP_DROPS=1` in the app and `DROPS_SERVICE_URL` in the API.

The native app has the same list ("Drops nearby" on the home screen): location is asked for only when you press "Use my location" and only while the app is open (expo-location, when-in-use), a typed place works the same way, and replies are announced to screen readers. The words, device-token and coordinate checks are shared through `@pokedex/core`. iOS and Android bundles build; not driven on a simulator yet.

**Known limitations.**

- Screen-reader checks (VoiceOver, NVDA, TalkBack) have not been run by a person.
- The native app is verified on the iOS simulator and the Android emulator only.
- The Pages workflow has not run on GitHub yet; its steps were run locally.
- Builds that read from GraphQL show an offline notice instead of saved data
  (Cache Storage cannot key POST requests).
- One commit in the history (`8594172`) does not build on its own: a file move
  was split across two commits.

## Ops

![The Ops page after nine questions answered by a local model](docs/demo/ops.png)

The Ops page (`/pokedex/ops`, web builds with the API) is the view to hand a
customer: is the AI answering, how fast, how often its answer was replaced by
the facts, and what it costs. It reads `GET /ops/summary` from pokedex-api,
which merges the API's own counters (requests by route and status, cache hit
rate, rate-limit rejections, upstream errors, search timeouts, latency
percentiles) with the search service's `GET /metrics/summary` (p50 and p95
per stage: retrieval, first words, writing the answer, whole request;
fallback, grounded and error rates; tokens and cost per request; models).
Both keep a bounded window in memory and store no questions or answers, only
their lengths. Values are text with units, the detail is in tables, and the
status is a word and an icon, not a colour. Auto-refresh (5 s) pauses while
the tab is hidden and starts off under reduced motion. Dark theme:
[docs/demo/ops-dark.png](docs/demo/ops-dark.png).

Measured once on this Mac (2026-12-20), the fixture app and pokedex-api in
front of services/search with `SEARCH_ANSWER_LLM=ollama:qwen3:1.7b`: 8 Ask
questions, then two on the sample shop in Your data (the script opened Ops
before the second finished, so the search window holds one). Load average 18.40 before the run and
68.40 after it (1-minute), so the latencies are pessimistic.

| What | Value |
| --- | --- |
| Search requests in the window | 9 (8 Ask streams, 1 Your data stream) |
| Retrieval p50 / p95 | 1.3 / 3.9 ms |
| First words p50 / p95 | 424 / 720 ms |
| Whole request p50 / p95 | 1.85 / 10.54 s |
| Answers shown as the model wrote them | 7 of 9 |
| Fallback to the facts answer (failed the grounding check) | 2 of 9 (22.2%) |
| Errors | 0 |
| Tokens | 2,488 in, 581 out (341 per request) |
| Cost | $0 (local model; a hosted model is priced from `gateway/prices.py`, never guessed) |
| API requests / cache hit rate | 19 / 47.8% (32 of 67 upstream reads) |

In the browser, six of the eight Ask questions reached "Answer ready" in 1.5
to 2.1 s; two took 7.1 and 10.9 s, which is the p95 above. Tests: `services/search/tests/test_metrics.py`,
`packages/pokedex-api/test/ops.spec.ts`, `packages/pokedex/src/features/ops`
and `e2e/adapter-specs/ops.spec.ts` (asks questions, checks the numbers
moved, axe WCAG 2.2 A/AA in both themes).

## Demo in five minutes (offline, no PokeAPI)

```bash
nvm use && corepack enable pnpm && pnpm install --frozen-lockfile
pnpm --filter @monorepo/pokemon-app run e2e:build:current   # production build against local fixtures
pnpm --filter @monorepo/pokemon-app run e2e:serve           # http://127.0.0.1:5207/pokedex/
```

Then: search "lynx", open Fernlynx, capture it, open Collection, and open
Compare (`/pokedex/compare?names=fernlynx,cloudseal,ripplet`). Switch the theme
in the header. Everything runs from the fixture server; no request leaves it.

- Recorded tour of the full stack (search, drops and the gateway included): `pnpm --filter @monorepo/pokemon-app run demo:record`, written to [docs/demo](docs/demo).
- CI, the same checks locally: `bash scripts/ci.sh` (also `.github/workflows/ci.yml`).
- Architecture decisions: [docs/architecture/decisions.md](docs/architecture/decisions.md).
- Rollback: [docs/rollback.md](docs/rollback.md).

## Getting started

Pinned toolchain: **Node 24.14.1** (`.nvmrc`, LTS, supported until April 2028) and **pnpm 10.33.0** (`packageManager` in `package.json`).
The workspace moved from Node 16, which reached end of life in 2023 and blocks current build tools (Vite and recent Playwright need Node 18 or newer). On a fresh clone, every package builds and tests the same on Node 24 as on Node 16.
The root `pnpm-lock.yaml` is the only lockfile used by the workspaces.

```bash
nvm install && nvm use                      # reads .nvmrc -> 24.14.1
corepack enable pnpm
pnpm install --frozen-lockfile              # never rewrites pnpm-lock.yaml
CYPRESS_INSTALL_BINARY=0 pnpm install --frozen-lockfile   # skip Cypress binary download
```

### Run

```bash
pnpm dev                  # every service + web dev server, opens app and Ops dashboard
pnpm dev:offline          # the same on fixture data
pnpm start                # production web build on the same services
pnpm start:pokemon        # only the web app (Vite), no services   http://localhost:3001/pokedex/
```

The Pokédex app honours `PORT`, e.g. `PORT=5201 pnpm --filter @monorepo/pokemon-app run start`.
It is built with Vite and served under `/pokedex/`. Build-time settings keep their `REACT_APP_*` names (`REACT_APP_POKEAPI_BASE_URL`, `REACT_APP_SPRITE_BASE_URL`, `REACT_APP_LOGO_URL`, `REACT_APP_RANDOM_SEED`, `REACT_APP_GRAPHQL_URL`) and are read from the environment or `.env` files.
Every build also writes `404.html`, a copy of `index.html`. GitHub Pages (the deploy target, published by hand with `.github/workflows/pages.yml`; see [docs/rollback.md](docs/rollback.md)) has no SPA fallback and serves that page, with status 404, for any path without a file. So `/pokedex/pokemon/<name>` boots the app and renders on a first visit, before the service worker is installed. The `github-pages` Playwright project serves the build without fallback (`STATIC_HOST=gh-pages`, port `E2E_PAGES_PORT`, default 5206) and checks every route on a first load and a reload.
With `REACT_APP_GRAPHQL_URL` set (for example `http://127.0.0.1:3100/graphql`), the catalog and detail pages load through the pokedex-api GraphQL endpoint; otherwise they use the REST API. The typed queries in `src/Services/queries.ts` are compiled against the API schema by `pnpm --filter @monorepo/pokemon-app run codegen` into `packages/pokedex-core/src/gql/`, and `typecheck` fails when that output is stale.

### Build, test, check

```bash
pnpm build                # pnpm -r run build (all packages)
pnpm test                 # pnpm -r run test (Jest, then Cypress where configured)
pnpm typecheck            # tsc in packages that define it
pnpm lint                 # ESLint in packages that define it
pnpm check:scripts        # verifies every root script and command in this README resolves
pnpm --filter @monorepo/pokemon-app run build     # type-check, then Vite production build -> packages/pokedex/build
pnpm --filter @monorepo/pokemon-app run preview   # serve that build under /pokedex/ (PORT, default 3001)
pnpm --filter @monorepo/pokemon-app run test:unit       # Vitest + coverage
```

### Every service with one command

```bash
pnpm --filter @monorepo/pokedex-api run build   # once
pnpm stack                 # offline fixtures, search, drops, API; Ctrl-C stops them
pnpm stack --live          # catalogue from PokeAPI instead of the fixtures
pnpm stack --llm ollama:qwen3:1.7b   # answers written by a local model (Ollama running)
pnpm stack:check           # probe a running stack; exit 1 if a service is not ready
```

Each service starts only after the one before it answers its health check;
logs go to `.stack/logs/<service>.log`. A service already running on its port
is reused, not started twice.

| Service  | Language            | Port | Health                            | Role                                                                   |
| -------- | ------------------- | ---- | --------------------------------- | ---------------------------------------------------------------------- |
| fixtures | Node                | 5203 | `/api/v2/pokemon-species?limit=1` | PokeAPI-shaped catalogue of 30 invented creatures; offline web build   |
| search   | Python (FastAPI)    | 5310 | `/health`                         | question → filter, hybrid retrieval, grounded answers                  |
| drops    | Rust (axum)         | 5222 | `/health`                         | spawns per map cell, server-side catch rules                           |
| api      | TypeScript (NestJS) | 5204 | `/health/ready`                   | REST + GraphQL gateway; cache, budgets, `traceparent` to every service |

Ports can be changed with `STACK_<NAME>_PORT`. `/health/ready` on the API
reports each service behind it (see the
[API README](packages/pokedex-api/README.md#health)).

### Pokédex API adapter

`packages/pokedex-api` is a NestJS 10 adapter in front of PokeAPI. It adds timeouts, caching, response validation and rate limiting. See its [README](packages/pokedex-api/README.md).

```bash
pnpm --filter @monorepo/pokedex-api run test
pnpm --filter @monorepo/pokedex-api run build
pnpm --filter @monorepo/pokedex-api run start   # http://127.0.0.1:3100/api/v2/
```

### Native app (`mobile/`, Expo)

An Expo (SDK 58, Expo Router) app for iOS and Android, kept outside the Yarn
workspaces so its React Native dependencies never touch the web app's. It
reuses the web app's typed GraphQL queries and client, the collection
normaliser and the comparison model (Metro watches those folders), and the
Forma native components from `vendor/forma-ui-0.2.0.tgz`, the same release the
web app uses.

- **Discover:** a virtualised list of every species with search; each row
  opens the creature and has its own Catch/Release button.
- **Details:** types, size, abilities and base stats; add to or remove from
  the comparison (a fourth is refused with a message, not dropped).
- **Collection and comparison** are kept on the device (AsyncStorage) and
  survive the app being closed. A caught creature's details are saved too,
  so the collection, its pages and the comparison open with no connection.
- **Reduced motion:** with the system setting on, screens appear without
  sliding.
- Deep links: `pokedex://pokemon/<name>`, `pokedex://collection`,
  `pokedex://compare` (in Expo Go: `exp://<host>:<port>/--/pokemon/<name>`).

Run it against the offline fixtures (no PokeAPI):

```bash
pnpm --filter @monorepo/pokedex-api run build            # once
bash mobile/scripts/serve-fixtures.sh       # fixtures :5231, GraphQL :5232
cd mobile && npm ci && npm test             # unit tests (vitest)
EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5232/graphql \
  EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL=http://127.0.0.1:5231/sprites/pokemon \
  npx expo start --port 8092
```

Pictures: list rows show each creature's 96 px sprite, the detail page its
official artwork, from PokeAPI's sprite repository by default
(`@pokedex/core` `artworkSources`, shared with the web app). The fixtures
mirror its paths and answer clients that cannot draw SVG (React Native)
with a generated PNG. When no picture loads, a letter tile in Forma colours
takes its place. Row pictures are decorative (the name is beside them);
the detail picture is labelled "Picture of <name>" for screen readers.
`8-images.yaml` checks the detail artwork is an image, not the letter tile
(simulator/emulator only: iOS simulator 3/3, Android emulator 3/3; with
the sprite host unreachable it fails, as it should).

Expo Go on Android caches pictures by URL. After the fixture artwork changes
(`pnpm --filter @monorepo/pokemon-app run fixtures:sprites`), start Metro once
with `EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL=http://localhost:5231/sprites/pokemon`
(a new cache key), or the emulator keeps showing the old pictures.

The Android emulator reaches the host at `10.0.2.2` by default; with
`adb reverse tcp:5232 tcp:5232` and `adb reverse tcp:8092 tcp:8092` the
same `127.0.0.1` URL works.

End-to-end flows (Maestro, Expo Go; `ios/` and `android/` differ only in
the app id, the steps are shared in `mobile/maestro/steps/`):

```bash
F="maestro test -e APP_URL=exp://127.0.0.1:8092"
$F mobile/maestro/ios/4-cleanup.yaml mobile/maestro/ios/1-discover.yaml mobile/maestro/ios/2-collect.yaml
xcrun simctl terminate booted host.exp.Exponent   # end the process (Android: adb shell am force-stop host.exp.exponent)
$F mobile/maestro/ios/2b-restart.yaml
# stop serve-fixtures.sh, end the process again, then:
$F mobile/maestro/ios/3-offline.yaml
# start serve-fixtures.sh again (the app stays open), then:
$F mobile/maestro/ios/3b-reconnect.yaml
# upgrade: restart Metro with "version": "1.0.1" in app.json, end the process, then:
$F mobile/maestro/ios/5-upgrade.yaml
$F mobile/maestro/ios/4-cleanup.yaml   # and set the version back
```

Drops nearby (type a place, catch a drop, refused second catch, catch in
the collection) runs against the Rust drops service with a pinned clock.
The service remembers catches, so start it fresh for each run, and end
Expo Go first: it keeps the last bundle across Maestro's `stopApp`, so a run
could otherwise test old code.

```bash
# terminal 1: drops-rs, pinned (ripplet drops within 40 m of 52.52, 13.405)
PORT=5222 DROPS_FIXED_NOW=1800000000 DROPS_SEED=e2e DROPS_DB=:memory: cargo run --release --manifest-path services/drops-rs/Cargo.toml
# terminal 2: fixtures + API with drops (pokedex-api reads DROPS_SERVICE_URL)
PORT=5203 BUILD_DIR=build-e2e-adapter node packages/pokedex/e2e/fixtures/server.js &
POKEAPI_UPSTREAM_URL=http://127.0.0.1:5203/api/v2/ DROPS_SERVICE_URL=http://127.0.0.1:5222 PORT=5204 HOST=127.0.0.1 node packages/pokedex-api/dist/main.js
# terminal 3
cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5204/graphql npx expo start --port 8092
# then
xcrun simctl terminate booted host.exp.Exponent   # Android: adb shell am force-stop host.exp.exponent
maestro test -e APP_URL=exp://127.0.0.1:8092 mobile/maestro/ios/6-nearby.yaml
```

Results (simulator/emulator only, not physical devices): iOS simulator
(iPhone 18 Pro, iOS 27.2) 3/3 and Android emulator (Medium_Phone) 3/3, each
run on a freshly fetched bundle. With the catch not saved to the collection
the flow fails at "Release Ripplet".

The flow taps "Show drops here" with the keyboard still up, as a person
would. That first failed on iOS: the tap only closed the keyboard. The
screen now keeps taps while the keyboard is open and closes the keyboard
when it loads drops, so the list is not hidden under it. After that fix:
iOS simulator 3/3, Android emulator 3/3 (each run on a freshly started,
pinned drops service: `DROPS_FIXED_NOW=1800000000 DROPS_SEED=e2e pnpm stack`).

Ask (a question, the grounded answer and its sources, removing a part of
how it was understood, narrowing by a type, a catch from the results):

```bash
pnpm stack                                     # terminal 1
cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5204/graphql npx expo start --port 8092
xcrun simctl terminate booted host.exp.Exponent   # Android: adb shell am force-stop host.exp.exponent
maestro test -e APP_URL=exp://127.0.0.1:8092 mobile/maestro/ios/7-ask.yaml
```

Results (simulator/emulator only): iOS simulator 3/3, Android emulator 3/3.
With "Remove" made a no-op the flow fails at "12 matches".

"Upgrade" is a new JavaScript bundle (1.0.0 → 1.0.1, shown as "Version …"
under the collection) opening over the data 1.0.0 kept, in Expo Go; installing
a newer native binary over an older one was not tried.

Verified on the iOS simulator and the Android emulator only, not on physical
devices.

### Performance budgets (Lighthouse CI)

```bash
pnpm --filter @monorepo/pokemon-app run e2e:build:current
cd packages/pokedex && pnpm perf    # CHROME_PATH=<Chrome> if Chrome is not installed
```

Lighthouse runs three times on Explore, a creature page and Compare, against
the offline fixture build with mobile emulation and simulated throttling.

| Budget                   | Fails at          | Measured (3 pages × 3 runs) |
| ------------------------ | ----------------- | --------------------------- |
| Accessibility score      | below 1.0         | 1.0                         |
| Best-practices score     | below 1.0         | 1.0                         |
| Cumulative layout shift  | above 0.1         | 0.000–0.063                 |
| Script transferred       | above 280 KB      | 255–264 KB                  |
| Total transferred        | above 500 KB      | 431–478 KB                  |
| Performance score        | warns below 0.85  | 0.88–0.89                   |
| Largest contentful paint | warns above 4.5 s | 3.65–3.78 s                 |

Score and LCP only warn: simulated timings moved with the load on the machine
(LCP up to 4.7 s while it was overloaded); bytes, accessibility and layout
shift did not. A build with 60 KB of extra script and a logo without alt text
failed three budgets (accessibility 0.92, script 313 KB, total 524 KB). The
service worker is blocked during these runs; with it, Lighthouse waits out its
45 s load timeout although the worker's requests finish within 0.4 s. The
`performance` job in `ci.yml` runs the same check (manual runs only).

### Offline browser tests (Pokédex)

```bash
pnpm --filter @monorepo/pokemon-app run e2e:install   # once: Playwright Chromium
pnpm --filter @monorepo/pokemon-app run e2e           # build against fixtures + run Playwright
pnpm --filter @monorepo/pokemon-app run e2e:serve     # browse the fixture build at http://127.0.0.1:5207/pokedex/
pnpm --filter @monorepo/pokemon-app run e2e:adapter   # the app through pokedex-api (GraphQL), with injected upstream faults
```

`e2e` builds the app with `REACT_APP_POKEAPI_BASE_URL`, `REACT_APP_SPRITE_BASE_URL`,
`REACT_APP_LOGO_URL` and `REACT_APP_RANDOM_SEED` pointing at a local fixture server
(`packages/pokedex/e2e/fixtures`) with original synthetic creatures and generated artwork.
Any request that leaves the fixture origin fails the test.

`e2e:adapter` builds pokedex-api and an app build that reads the catalog and detail through its GraphQL endpoint.
The browser may reach exactly two origins: the fixture server on :5203 (app, sprites) and the adapter on :5204 (`E2E_APP_PORT` / `E2E_ADAPTER_PORT` move them, e.g. `E2E_APP_PORT=5208 E2E_ADAPTER_PORT=5209 pnpm --filter @monorepo/pokemon-app run e2e:adapter`);
the adapter uses the fixture server's `/api/v2/` as its upstream. A browser request to any other origin, or for data
on the fixture origin (bypassing the adapter), fails the test. Error states are exercised by making upstream paths
fail on purpose (`FIXTURE_FAULTS=1`, see `e2e/fixtures/server.js`).

## Technologies & Approaches:

- [x] General:
  - [x] Monorepo
  - [x] pnpm
  - [x] TypeScript and Typedoc
  - [x] Reusable components
  - [x] Documentation:
    - [x] ADd documents folder
    - [x] Doc - how to start
    - [x] Doc - how it works with architectural diagram
    - [x] add structure description readme
    - [x] Added troubleshooting doc
    - [x] Add TypeDoc
- [x] Testing:
  - [x] Cypress
    - [x] lighthouse and a11y review
    - [x] Visual Regression Testing
    - [x] unit tests
- [x] Styles
  - [x] SCSS
  - [x] Forma design tokens (one release for web and React Native)
- [x] DevOps and EngExcellence:
  - [x] DotFiles:
    - [x] add .nvmrc with version
    - [x] Add .npmrc
  - [x] Linters:
    - [x] Move linter configs to separate files
    - [x] Add Eslint, Prettier
    - [x] Add Husky
  - [x] Git Commit template
  - [x] Git PR template
  - [x] Git auto PR deployment
  - [x] Eslint, Stylelint, Prettier, Husky precommit
  - [x] Stylelint, scss support
  - [x] GitHub issues templates and workflows action "Build to GitHub pages"
  - [x] Browsers list with browser support: latest 2 versions of Chrome, Firefox, Safari, Edge, Opera.
  - [x] Vite

## Next Plans

- [ ] Add Mirage.js support
- [ ] Add TypeScript Decorators
- [ ] Add Progressive Web Application support (Workbox)
- [ ] export vscode configs extensions and settings
