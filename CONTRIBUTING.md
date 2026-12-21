# Contributing

Thanks for helping. This guide covers setup, the daily commands, tests,
commits and project boundaries. [AGENTS.md](AGENTS.md) has the engineering
rules every contributor (human or agent) follows.

## Setup

Requirements: Node from `.nvmrc` (24.14.1) and pnpm through Corepack. The
Python search service needs [uv](https://docs.astral.sh/uv/); the Rust
services and the desktop shell need a Rust toolchain with Cargo.

```sh
nvm use                          # reads .nvmrc
corepack enable                  # provides the pinned pnpm (packageManager)
pnpm install --frozen-lockfile
```

The Expo app in `mobile/` keeps its own npm lockfile; run `npm ci` there
before working on it.

## Run the product

```sh
pnpm dev            # every service and the web app, with a live terminal panel
pnpm dev:offline    # the same, against offline fixtures only (no network)
pnpm start          # serve the production build
```

`scripts/dev.mjs` also accepts `--no-open`, `--no-llm` and `--plain`
(plain log lines for CI and pipes), for example `node scripts/dev.mjs --plain`.
Logs go to `.stack/logs/`.

## Nx

Nx runs every project locally (Nx Cloud is off). Projects: the web app
`@monorepo/pokemon-app`, the API `@monorepo/pokedex-api`, the shared library
`@pokedex/core`, `pokedex-mobile`, `pokedex-desktop`, and the services
`pokedex-search`, `pokedex-search-rs` and `pokedex-drops-rs`.

```sh
pnpm affected                                   # lint, typecheck, test for what changed since main
pnpm exec nx show projects --affected           # list affected projects without running anything
pnpm graph                                      # open the project graph
pnpm exec nx run-many -t test                   # one target for every project (also: pnpm test)
pnpm exec nx run-many -t lint -p @monorepo/pokedex-api  # one target for chosen projects
pnpm exec nx run @monorepo/pokemon-app:build    # one target of one project
```

Root shortcuts: `pnpm build`, `pnpm test`, `pnpm typecheck`, `pnpm lint`.
`build`, `lint`, `typecheck`, `test` and `evals` are cached; `pnpm clean`
resets the cache.

## Tests

| Layer                         | Where                                                   | Run                                           |
| ----------------------------- | ------------------------------------------------------- | --------------------------------------------- |
| Shared core unit (Vitest)     | `packages/pokedex-core`                                 | `pnpm exec nx run @pokedex/core:test`         |
| Web unit (Vitest)             | `packages/pokedex/src`                                  | `pnpm exec nx run @monorepo/pokemon-app:test` |
| API (Jest, fake upstream)     | `packages/pokedex-api/test`                             | `pnpm exec nx run @monorepo/pokedex-api:test` |
| Web e2e (Playwright, offline) | `packages/pokedex/e2e/specs`, `adapter-specs`, `matrix` | `pnpm verify:e2e`                             |
| Visual regression             | `packages/pokedex/e2e/visual`                           | `pnpm verify:visual`                          |
| Mobile unit (Vitest)          | `mobile/src`                                            | `pnpm exec nx run pokedex-mobile:test`        |
| Mobile flows (Maestro)        | `mobile/maestro`                                        | manual, on a device or simulator              |
| Search service (pytest)       | `services/search/tests`                                 | `pnpm exec nx run pokedex-search:test`        |
| Retrieval evals               | `services/search/evals`                                 | `pnpm exec nx run pokedex-search:evals`       |
| Rust services (cargo test)    | `services/search-rs`, `services/drops-rs`               | `pnpm exec nx run pokedex-search-rs:test`     |
| Repo scripts and boundaries   | `scripts/*.test.mjs`                                    | `pnpm check:scripts`                          |
| Compose stack                 | `deploy/compose.test.mjs`                               | `node --test deploy/compose.test.mjs`         |

Tests default to offline fixtures; live requests and local model downloads
stay opt-in. Add a regression test for every behaviour change and never
weaken an existing assertion to get green. Run `pnpm check:scripts` after
changing commands, scripts or tooling. CI workflows in `.github/workflows`
run only when started by hand.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/) with a
lower-case subject: `type(scope): what changes`, for example
`fix(api): give streamed answers their own time limit`. Common types: `feat`,
`fix`, `test`, `docs`, `build`, `ci`, `refactor`, `chore`, `style`. Scopes name
the area (`web`, `api`, `core`, `mobile`, `search`, `search-rs`, `drops-rs`,
`desktop`, `deploy`, `dev`, `deps`, ...). The body says why and which checks
ran. `.gitmessage` holds the template:

```sh
git config commit.template .gitmessage
```

No commit hooks are installed and no linter checks messages, so the
convention is kept by review. Keep one coherent change per commit, and keep
credentials, local paths and machine state out of it.

## Project boundaries

Every Nx project has a `type:*` tag (`app`, `service`, `lib`) and a
`platform:*` tag (`web`, `mobile`, `desktop`, `server`, `any`), set in its
`package.json` (`nx.tags`) or `project.json`. `scripts/workspace.test.mjs`
reads the Nx graph and enforces:

- libraries depend only on libraries;
- services never depend on apps;
- apps are peers; only the desktop shell embeds another app (the web build);
- web and mobile share code only through `@pokedex/core`.

## Adding a project

1. Create it under `packages/` (pnpm package, picked up by
   `pnpm-workspace.yaml`) or in its own folder with a `project.json` whose
   targets call the project's own tools through `nx:run-commands` (see
   `services/search/project.json`).
2. Give it a `name`, a `type:*` and a `platform:*` tag, and `build`, `lint`,
   `typecheck` or `test` targets as they apply.
3. Add it to the project list in `scripts/workspace.test.mjs`, run
   `pnpm install --frozen-lockfile` (or `pnpm install` when its dependencies
   change, then commit the lockfile), and check `pnpm graph` and
   `pnpm check:scripts`.
4. Document its commands in the README; `pnpm check:scripts` validates them.

## Pull requests

Open pull requests against `main`. Describe what changed and how to check it
(see `.github/PULL_REQUEST_TEMPLATE.md`), and list the checks you ran.
Security issues go through [SECURITY.md](SECURITY.md), not public issues.
