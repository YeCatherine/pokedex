# Development

How to set up, run and build the monorepo. Tests and quality gates:
[testing.md](testing.md). The Expo app: [mobile.md](mobile.md).

## Toolchain

Pinned: **Node 24.14.1** (`.nvmrc`) and **pnpm 10.33.0** (`packageManager`
in `package.json`), TypeScript 6.0.3 in every TypeScript project, React
19.3.0 in the web and Expo apps. The root `pnpm-lock.yaml` is the lockfile
of the pnpm workspace; `mobile/` and `desktop/` keep their own npm
lockfiles. The Python service uses [uv](https://docs.astral.sh/uv/), the
Rust services Cargo. See [pnpm.md](pnpm.md) for the workspace boundaries.

```bash
nvm install && nvm use                      # reads .nvmrc -> 24.14.1
corepack enable pnpm
pnpm install --frozen-lockfile              # never rewrites pnpm-lock.yaml
```

Also in the repo: TypeDoc (`pnpm docs`), ESLint and Prettier, Husky hooks,
a commit message template (`.gitmessage`), a PR template, Vite, Vitest, Jest
(API), Playwright, Lighthouse CI and GitHub Actions workflows (`ci`, `pages`,
`evals`, `search`, `desktop`; all run only when started by hand).

## Run

```bash
pnpm dev                  # every service + web dev server, opens app and Ops dashboard
pnpm dev:offline          # the same on fixture data
pnpm start                # production web build on the same services
pnpm start:pokemon        # only the web app (Vite), no services   http://localhost:3001/pokedex/
```

A terminal panel (React for the command line,
[Ink](https://github.com/vadimdemedes/ink)) shows each service with its
state and URL while it starts. Once every row is ✔ the browser opens the app
and the Ops dashboard; keys `a` app, `o` Ops dashboard, `g` GraphQL, `l`
logs, `q` quit. Service output goes to `.stack/logs/`; `--plain` prints
lines instead (CI, pipes). When Ollama has `qwen3:1.7b` the answers are
written by that local model, otherwise from catalogue facts.

| URL                               | What                                                |
| --------------------------------- | --------------------------------------------------- |
| http://localhost:5201/pokedex/    | the app (`pnpm start`: port 5200)                   |
| http://localhost:5201/pokedex/ops | Ops dashboard: latency, fallbacks, cost per request |
| http://127.0.0.1:5204/graphql     | GraphQL gateway                                     |

The web app honours `PORT`, e.g. `PORT=5201 pnpm --filter @monorepo/pokemon-app run start`.
It is built with Vite and served under `/pokedex/`.

### Build-time settings

The web build reads `VITE_*` settings from the environment or `.env` files
into `import.meta.env`:

| Setting                                                          | Meaning                                                                                  |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `VITE_POKEAPI_BASE_URL`, `VITE_SPRITE_BASE_URL`, `VITE_LOGO_URL` | REST catalogue, sprites and header logo (default: public PokeAPI)                        |
| `VITE_GRAPHQL_URL`                                               | read the catalogue and detail through pokedex-api instead of REST                        |
| `VITE_VISUAL_INDEX_URL`                                          | the Describe index                                                                       |
| `VITE_COMPARE_REMOTE_URL`, `VITE_COMPARE_REMOTE_TIMEOUT_MS`      | load Compare as a federated remote ([compare-remote.md](architecture/compare-remote.md)) |
| `VITE_DROPS`, `VITE_OPS`                                         | Drops nearby on (`1`); Ops off (`0`)                                                     |
| `VITE_MAP_TILE_URL`, `VITE_GEOCODER_URL`, `VITE_NEARBY_DEFAULT`  | Nearby map tiles, place search and start place                                           |
| `VITE_SPECIES_NAMES_URL`                                         | translated species names                                                                 |
| `VITE_RANDOM_SEED`, `VITE_BUILD_ID`, `VITE_DESKTOP`              | deterministic tests, the build shown in the footer, the desktop shell                    |

The Create React App names (`REACT_APP_*`) still work for one release: when
`VITE_<NAME>` is not set, the build copies `REACT_APP_<NAME>` over and warns
(`packages/pokedex/src/legacyEnv.ts`, `vite.legacy-env.ts`). `VITE_` wins
when both are set. The Docker image's CSP script (`deploy/web/csp.mjs`)
does the same for the map and geocoder.

With `VITE_GRAPHQL_URL` set (for example `http://127.0.0.1:3100/graphql`),
the catalogue and detail pages load through the pokedex-api GraphQL
endpoint; otherwise they use the REST API. The typed queries in
`packages/pokedex-core/src/queries.ts` (and in the web sources) are compiled
against the API schema by `pnpm --filter @monorepo/pokemon-app run codegen`
into `packages/pokedex-core/src/gql/`, and `typecheck` fails when that
output is stale.

Every build also writes `404.html`, a copy of `index.html`. GitHub Pages (the
deploy target, published by hand with `.github/workflows/pages.yml`; see
[rollback.md](rollback.md)) has no SPA fallback and serves that page, with
status 404, for any path without a file. So `/pokedex/pokemon/<name>` boots
the app on a first visit, before the service worker is installed. The
`github-pages` Playwright project serves the build without fallback
(`STATIC_HOST=gh-pages`, port `E2E_PAGES_PORT`, default 5206) and checks
every route on a first load and a reload.

The Pages site is the static live demo, not this build: Pages cannot run an
API or answer query strings. `pnpm --filter @monorepo/pokemon-app run
build:pages-demo` (`packages/pokedex/scripts/build-pages-demo.mjs`) builds the
app for `/pokedex-monorepo/` into `packages/pokedex/build-pages` with
`VITE_STATIC_API=1` and `VITE_DEMO_TOUR=1`:

- `VITE_STATIC_API=1` adds an axios request interceptor that reads each REST
  answer from a JSON file under the API base, one file per request
  (`src/shared/data/staticApi.ts`: `pokemon/7` → `pokemon/7.json`,
  `pokemon-species?limit=1200` → `pokemon-species/__q/limit=1200.json`).
  Without the flag there is no interceptor.
- The script snapshots every answer the app reads from the fixture server
  into `build-pages/demo-data/`, with both sprite paths as PNGs, the logo,
  the visual index and the species names, then walks every route in
  Chromium on a Pages-like host and fails on any failed request or request
  to another host. Without `VITE_GRAPHQL_URL` the server features (Ask, the
  agent, Drops, Your data, Ops) are built out.
- `VITE_DEMO_TOUR=1` adds the "Static demo" note and the guided tour
  (`src/features/demo-tour/`, react-joyride, lazy-loaded; other builds do not
  contain it). It opens once per browser on Explore, `?tour=1` forces it,
  and "Take the tour" restarts it.

`build:pages-demo:live` (the same script with `--live`) builds what Pages
publishes: the same app and tour on real Pokémon. It sets `VITE_DEMO_TOUR=1`
and `VITE_DEMO_DATA=live` and leaves the PokéAPI defaults, so the visitor's
browser reads pokeapi.co and the PokeAPI sprites directly and no Pokémon data
or artwork is copied into the build. The walk then allows only those two
hosts, so it needs the network. The note reads "Live demo" and the welcome
step says where the data comes from.

### Web source layout

`packages/pokedex/src`:

| Folder                | Holds                                                                                                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/<feature>/` | each page with its components, hooks and data code: explore (home), pokemon (detail and move pages), collection, compare, smart-search, ask, describe, catalogue (Your data), nearby, ops, not-found |
| `shared/layout/`      | the app shell: layout, header, footer, bottom navigation                                                                                                                                             |
| `shared/ui/`          | the Forma kit wrapper, icons and components used by more than one feature                                                                                                                            |
| `shared/hooks/`       | hooks used by more than one feature (catalogue, collection, local storage)                                                                                                                           |
| `shared/data/`        | the REST/GraphQL data layer, the collection store and evolution data                                                                                                                                 |
| `i18n/`, `theme/`     | languages and translations; Forma theme and its toggle                                                                                                                                               |
| `offline/`, `pwa/`    | saved-for-offline data and cache policy; service worker updates                                                                                                                                      |
| `contracts/`          | the versioned contract of the federated Compare module                                                                                                                                               |
| `desktop/`            | Ask answered in the Tauri shell by the in-process Rust search                                                                                                                                        |
| `Types/`              | shared data types                                                                                                                                                                                    |

## Monorepo (Nx)

Nx 24 runs every project in the repository, whatever its language: the pnpm
workspace (`packages/*`) is discovered from its `package.json` files, and the
Expo app, the Tauri shell and the Python and Rust services from their
`project.json`. Each keeps its own toolchain (pnpm, npm, uv, Cargo); Nx adds
the dependency graph, caching of build, lint, typecheck and test, and
`nx affected`. It runs locally only (`neverConnectToCloud`).

```mermaid
flowchart LR
  core["@pokedex/core<br/>type:lib"]
  web["@monorepo/pokemon-app<br/>type:app · web"]
  mobile["pokedex-mobile<br/>type:app · mobile"]
  desktop["pokedex-desktop<br/>type:app · desktop"]
  api["@monorepo/pokedex-api<br/>type:service · TS"]
  search["pokedex-search<br/>type:service · Python"]
  searchrs["pokedex-search-rs<br/>type:service · Rust"]
  drops["pokedex-drops-rs<br/>type:service · Rust"]
  web --> core
  mobile --> core
  desktop --> web
  desktop --> searchrs
```

The arrows are build dependencies. At run time the clients call the API over
HTTP, and the API calls search and drops. `scripts/workspace.test.mjs` reads the
graph and enforces the rules behind it: libraries depend only on libraries,
services never on apps, and apps are peers. The one exception is the desktop
shell, which embeds the web build, so mobile can never import web code.
The same rules hold at the import level: `@nx/enforce-module-boundaries`
runs in the ESLint config of the web app, the API, `@pokedex/core` and the
Expo app, with the constraints in
[`eslint.config.boundaries.mjs`](../eslint.config.boundaries.mjs).

## Build, test, check

```bash
pnpm build                # nx run-many -t build (web, API, Rust release binaries, desktop bundle)
pnpm test                 # nx run-many -t test (TypeScript, Python and Rust)
pnpm typecheck            # tsc in every TypeScript project
pnpm lint                 # ESLint, ruff, cargo fmt + clippy
pnpm affected             # lint, typecheck and test only what changed since main
pnpm graph                # the Nx project graph in the browser
pnpm check:scripts        # every root script and every pnpm command in the README and docs/ resolves
pnpm verify:tests         # core, API, web unit and mobile tests in one go
pnpm --filter @monorepo/pokemon-app run build     # type-check, then Vite production build -> packages/pokedex/build
pnpm --filter @monorepo/pokemon-app run preview   # serve that build under /pokedex/ (PORT, default 3001)
pnpm --filter @monorepo/pokemon-app run test:unit       # Vitest with the coverage gate
```

CI, the same checks locally: `bash scripts/ci.sh` (also `.github/workflows/ci.yml`).

## Demo in five minutes (offline, no PokeAPI, no services)

```bash
nvm use && corepack enable pnpm && pnpm install --frozen-lockfile
pnpm --filter @monorepo/pokemon-app run e2e:build:current   # production build against local fixtures
pnpm --filter @monorepo/pokemon-app run e2e:serve           # http://127.0.0.1:5207/pokedex/
```

Then: search "lynx", open Fernlynx, capture it, open Collection, and open
Compare (`/pokedex/compare?names=fernlynx,cloudseal,ripplet`). Switch the theme
in the header. Everything runs from the fixture server; no request leaves it.

## Every service with one command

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

| Service  | Language            | Port | Health                            | Role                                                                     |
| -------- | ------------------- | ---- | --------------------------------- | ------------------------------------------------------------------------ |
| fixtures | Node                | 5203 | `/api/v2/pokemon-species?limit=1` | PokeAPI-shaped catalogue of 30 invented creatures; offline web build     |
| search   | Python (FastAPI)    | 5310 | `/health`                         | question → filter, hybrid retrieval, grounded answers, agent, catalogues |
| drops    | Rust (axum)         | 5222 | `/health`                         | spawns per map cell, server-side catch rules                             |
| api      | TypeScript (NestJS) | 5204 | `/health/ready`                   | REST + GraphQL gateway; cache, budgets, `traceparent` to every service   |

Ports can be changed with `STACK_<NAME>_PORT`. `/health/ready` on the API
reports each service behind it (see the
[API README](../packages/pokedex-api/README.md#health)). For a single-host
deployment with Docker Compose, see [deploy/README.md](../deploy/README.md) and
[docs/runbook.md](runbook.md).

## Pokédex API

`packages/pokedex-api` is the one gateway (NestJS 12 on Express 5) in front
of PokeAPI and the services: GraphQL for reads, REST for streams, health and
Ops; timeouts, caching, response validation, rate limits and upstream read
budgets. See its [README](../packages/pokedex-api/README.md).

```bash
pnpm --filter @monorepo/pokedex-api run test    # Jest with the coverage gate
pnpm --filter @monorepo/pokedex-api run build
pnpm --filter @monorepo/pokedex-api run start   # http://127.0.0.1:3100/api/v2/
```

## Desktop app (`desktop/`, Tauri)

The web build in a native window, with Ask answered by the Rust search
engine running inside the app over a catalogue compiled into the binary:
asking needs no server and no network. Release `.app` 11.6 MiB; a smoke
build that asks a question in the real window passed 3 of 3 runs. See
[desktop/README.md](../desktop/README.md).
