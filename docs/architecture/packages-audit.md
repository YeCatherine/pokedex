# Packages audit and canonical Pokédex app

The canonical-app decision and its reasons are the durable part of this document.
The package and route tables are a **snapshot as of `299c49c`** (Sept 2022 `main`), observed on Node 16.16.0 and Yarn 1.22.19 with a frozen-lockfile install.
Later commits change some of these results, so take current status from the scripts and test runs, not from this snapshot.

## Packages (as of `299c49c`)

| Package (workspace name)                                 | Stack                                                                                                         | Build                                                                             | Dev server                               | Data source                                                                                                                 | Unit tests                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `packages/pokedex` (`@monorepo/pokemon-app`)             | CRA 5 (craco for `start`, react-scripts for `build`), react-router 6, Bootstrap 5, CRA Workbox service worker | passes                                                                            | compiles with warnings, `:3001/pokedex/` | PokeAPI REST (`https://pokeapi.co/api/v2/`) via axios; sprites from `raw.githubusercontent.com`; captures in `localStorage` | 3 suites / 4 tests pass                              |
| `packages/pokedex-rest` (`@monorepo/pokedex-rest`)       | CRA 5 + craco (`@/` alias), MUI 5, atomic-design folders, `@monorepo/components`                              | fails: ESLint errors in `src/service-worker.ts`; compiles when ESLint is disabled | "Failed to compile" overlay (ESLint)     | same PokeAPI REST service                                                                                                   | 1 of 4 suites load: Jest does not map the `@/` alias |
| `packages/pokedex-graphql` (`@monorepo/pokedex-graphql`) | CRA 5, MUI 4 + 5                                                                                              | passes only when `CI` is unset (an unused-variable warning becomes an error)      | not used                                 | Dgraph Cloud GraphQL endpoint, which **no longer resolves (DNS NXDOMAIN)**; the UI stays on "LOADING"                       | 1 test passes                                        |
| `packages/components` (`@monorepo/components`)           | shared React/MUI components consumed as source (craco `babel-loader` include)                                 | no build                                                                          | n/a                                      | n/a                                                                                                                         | test script disabled (`test0`); 7 stories            |
| `packages/form` (`@monorepo/form`)                       | CRA 5 + craco, MUI, json-server on `:4002`                                                                    | fails: ESLint/Prettier errors; compiles when ESLint is disabled                   | `:3005` plus json-server                 | `src/server/db.json` seeded from `db.base.json`                                                                             | 1 of 2 suites load (`@/` alias)                      |
| `packages/typescript-mvc` (`@monorepo/typescript-mvc`)   | vanilla TypeScript, webpack 5, SCSS                                                                           | compiles, but the process does not exit (`BundleAnalyzerPlugin` serves `:8888`)   | `:3030`                                  | `public/host-app-data.json`                                                                                                 | 1 suite / 3 tests pass                               |
| `packages/storybook` (`@monorepo/storybook`)             | Storybook 6 aggregator                                                                                        | not run                                                                           | not run                                  | n/a                                                                                                                         | n/a                                                  |

`typecheck` passes in every package that defines it. `lint` fails in every package that defines it.

## Routes of the Pokédex apps (as of `299c49c`)

| Route                                                                | `pokedex` (served under `/pokedex/`)                                   | `pokedex-rest`                                                                   |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `/` list, search, sort, capture, random "See also", captured sidebar | works (loads all ~1,200 species and their images up front)             | works, but every card shows placeholder copy ("Lizards are a widespread group…") |
| `/pokemon/:name` detail, stats, abilities, evolution                 | works                                                                  | works; stats render as `hp -45`                                                  |
| `/move/:name`                                                        | works                                                                  | works                                                                            |
| `/captured`                                                          | n/a                                                                    | renders the sidebar; the table is empty until something is captured              |
| unknown route                                                        | **empty main area**: `<Route element={<Page404/>}/>` has no `path="*"` | **blank page**: same issue, and no layout                                        |

## Canonical app: `packages/pokedex`

Development continues in `packages/pokedex` for these reasons:

1. It is the only Pokédex package that builds without disabling lint.
2. It is the deployed app (`homepage: https://yecatherine.github.io/pokedex/`, router `basename="/pokedex"`), and the root README links `localhost:3001/pokedex` to it.
3. All three main routes work against the live PokeAPI, and its unit tests pass.

`pokedex-rest` refactors the same data model into atomic-design components backed by `@monorepo/components`. It remains the reference for component structure, but it has lint debt, broken Jest aliasing and placeholder copy.
`pokedex-graphql` cannot run until it gets a new GraphQL backend.
`form` and `typescript-mvc` are unrelated examples and are kept as they are.

## Removed (2026-12-20)

`pokedex-rest`, `pokedex-graphql`, `components`, `form`, `typescript-mvc` and `storybook` came from the original monorepo template and no Pokédex code depended on them. They were removed so the workspace holds one app: `packages/pokedex`, its API (`packages/pokedex-api`) and its shared core (`packages/pokedex-core`). The tables above stay as the snapshot that justified the choice; the packages are still in Git history at `299c49c`.
