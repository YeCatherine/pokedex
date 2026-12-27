# Testing and quality gates

Everything here runs offline on fixture data, without a model. Counts are
from the commit the [README](../README.md#results) names; older dated
measurements say when they were taken.

## Every test target

```bash
(cd mobile && npm ci)     # once after the root pnpm install, and when the mobile lockfile changes
pnpm test                 # nx run-many -t test: TypeScript, Python and Rust
pnpm affected             # only what changed since main
bash scripts/ci.sh        # the CI checks locally (also .github/workflows/ci.yml)
```

One project at a time:

```bash
pnpm --filter @pokedex/core run test                               # 77 tests: explore search, Ask edits, stream reducers
pnpm --filter @monorepo/pokedex-api run test                       # 227 tests: gateway, limits, relays, Ops
pnpm --filter @monorepo/pokemon-app run test:unit                  # 405 tests: web unit and component tests
pnpm --dir mobile run test                                         # 48 tests: Expo app logic
(cd services/search && uv run pytest -q)                           # 213 tests: retrieval, grounding, agent, catalogues, metrics
(cd services/search && uv run python -m pokedex_search.evals)      # retrieval gate on 142 questions
(cd services/search && uv run python -m pokedex_search.agent.evals)  # agent gate on 30 tasks (rules planner)
(cd services/search-rs && cargo test)                              # Rust parity: same top 10 as Python on 142 questions
(cd services/drops-rs && cargo test)                               # spawn determinism and catch rules
```

With Ollama and `qwen3:1.7b`: `uv run python evals/report.py --rerank
ollama:qwen3:1.7b` in `services/search` reproduces the provider table
([evals README](../services/search/evals/README.md)).

## Coverage gates

Each test target fails when coverage drops below the level measured when
the gate was set (rounded down), so coverage can only go up.

| Project                      | Statements | Branches | Functions | Lines | Where                                            |
| ---------------------------- | ---------- | -------- | --------- | ----- | ------------------------------------------------ |
| web (`packages/pokedex`)     | 92         | 85       | 88        | 92    | `vite.config.ts` (`test.coverage.thresholds`)    |
| `@pokedex/core`              | 97         | 93       | 95        | 97    | `vitest.config.ts`; generated `src/gql` excluded |
| API (`packages/pokedex-api`) | 98         | 85       | 97        | 98    | `jest.config.js` (`coverageThreshold`)           |
| Expo app (`mobile/`)         | 15         | 81       | 58        | 15    | `vitest.config.ts` (`src/` and `app/`)           |
| search (`services/search`)   |            |          |           | 85    | `pyproject.toml` (`fail_under`)                  |

The Expo app's line coverage is low because its screens (`app/`) have no
component tests yet; the gate keeps it from falling further.

## Lint and module boundaries

`pnpm lint` runs ESLint, ruff and `cargo fmt` + clippy. In the TypeScript
projects ESLint also enforces the Nx module boundaries
([development.md](development.md#monorepo-nx)), and
`scripts/workspace.test.mjs` checks the project graph. `pnpm check:scripts`
checks that every root script and every `pnpm` command shown in the README
and in `docs/` resolves to a real script.

## Browser tests

```bash
pnpm --filter @monorepo/pokemon-app run e2e:install   # once: Playwright Chromium
pnpm --filter @monorepo/pokemon-app run e2e           # build against fixtures + run Playwright
pnpm --filter @monorepo/pokemon-app run e2e:serve     # browse the fixture build at http://127.0.0.1:5207/pokedex/
pnpm --filter @monorepo/pokemon-app run e2e:adapter   # the app through pokedex-api (GraphQL), with injected upstream faults
```

`e2e` builds the app with `VITE_POKEAPI_BASE_URL`, `VITE_SPRITE_BASE_URL`,
`VITE_LOGO_URL` and `VITE_RANDOM_SEED` pointing at a local fixture server
(`packages/pokedex/e2e/fixtures`) with original synthetic creatures and generated artwork.
Any request that leaves the fixture origin fails the test
([ADR 0008](adr/0008-offline-fixtures-for-tests.md)).

`e2e:adapter` builds pokedex-api and an app build that reads the catalog and detail through its GraphQL endpoint.
The browser may reach exactly two origins: the fixture server on :5203 (app, sprites) and the adapter on :5204 (`E2E_APP_PORT` / `E2E_ADAPTER_PORT` move them, e.g. `E2E_APP_PORT=5208 E2E_ADAPTER_PORT=5209 pnpm --filter @monorepo/pokemon-app run e2e:adapter`);
the adapter uses the fixture server's `/api/v2/` as its upstream. A browser request to any other origin, or for data
on the fixture origin (bypassing the adapter), fails the test. Error states are exercised by making upstream paths
fail on purpose (`FIXTURE_FAULTS=1`, see `e2e/fixtures/server.js`).

Other suites, all offline:

| Command                                                  | What                                                                                                                                                                 |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @monorepo/pokemon-app run e2e`            | offline suite, desktop and mobile Chromium, plus the GitHub Pages project                                                                                            |
| `pnpm --filter @monorepo/pokemon-app run e2e:adapter`    | the app through pokedex-api and the Python service, with faults                                                                                                      |
| `pnpm --filter @monorepo/pokemon-app run e2e:nearby`     | Drops nearby and the language/axe checks                                                                                                                             |
| `pnpm --filter @monorepo/pokemon-app run e2e:camera`     | the Camera page with the real CLIP model and text reader, offline after install; fill the cache first with `node scripts/vision-cache.mjs` (about 105 MB, network)   |
| `pnpm --filter @monorepo/pokemon-app run e2e:remote`     | Compare loaded as a federated remote                                                                                                                                 |
| `pnpm --filter @monorepo/pokemon-app run e2e:pages-demo` | the static GitHub Pages demo (`build-pages/`) on a Pages-like host: tour, deep link, Find, Describe, capture, language, theme, axe with the tour open, no other host |
| `pnpm verify:visual`                                     | visual regression of the main screens                                                                                                                                |

Earlier Playwright run (source now at `8326e2e`, before the Pages demo) — offline 244 passed (4 skipped), adapter 79 passed
(1 skipped), nearby 14, Compare remote 24, visual 14.

## Performance budgets (Lighthouse CI)

```bash
pnpm --filter @monorepo/pokemon-app run e2e:build:current
cd packages/pokedex && pnpm perf    # CHROME_PATH=<Chrome> if Chrome is not installed
```

Lighthouse runs three times on Explore, a creature page and Compare, against
the offline fixture build with mobile emulation and simulated throttling.
Budgets are in `packages/pokedex/lighthouserc.cjs`; measured on 2026-12-19.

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

## Recording the demo

The [README tour](../packages/pokedex/e2e/demo/live-tour.spec.ts) records
the Pages app in Chromium. It checks that the artwork in view has loaded,
captures six clips and joins them into a GIF and MP4. It also refreshes
the four mobile web screenshots and the guided tour image. This command needs
internet access to PokéAPI and its sprite host, plus ffmpeg on your PATH.

```bash
pnpm --filter @monorepo/pokemon-app run demo:record:live
```

The [full-stack tour](../packages/pokedex/e2e/demo/tour.spec.ts) also covers Ask
and nearby drops. It drives the app `pnpm start` serves, on real PokéAPI data,
and each step's expectations must pass before it is recorded. Both commands
replace `docs/demo/pokedex-tour.gif` and `docs/demo/pokedex-tour.mp4`; run the
one above last to keep its tour in the README.

```bash
pnpm start --no-open                                 # terminal 1: production build, real data, every service
pnpm --filter @monorepo/pokemon-app run demo:record  # terminal 2: needs ffmpeg; writes docs/demo/
```

`DEMO_URL` and `DEMO_API` point the recording at another stack.

## Other checks (dated)

| Check            | Result                                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Browser matrix   | Chromium, WebKit, Firefox × 4 widths × dark/light: 24/24, three runs (2026-12-18)                                            |
| Accessibility    | axe WCAG 2.0/2.1/2.2 A and AA, 8 pages × 2 themes × desktop/mobile, plus scripted keyboard, reflow and reduced-motion checks |
| Layout stability | worst CLS 0.018 across pages (mobile list was 0.21 before the fix; 2026-12-18)                                               |
| CSS shipped      | main stylesheet 78–105 kB raw, about 13 kB gzipped (197 kB before Bootstrap was removed)                                     |
| Native app       | Maestro flows on the iOS simulator and the Android emulator, 3/3 each ([mobile.md](mobile.md))                               |
| Evals            | 142 retrieval questions, 135 + 26 + 18 Describe queries, 45 Describe answers, 30 agent tasks, 34 own-catalogue questions     |
