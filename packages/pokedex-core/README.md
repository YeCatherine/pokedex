# @pokedex/core

The Pokédex logic every client shares: the web app, the Compare remote and the
React Native app (`mobile/`). Platform-free on purpose: no DOM, no React, no
storage, no runtime dependencies. Each app keeps its own UI and its own storage.

| Module | What it holds |
|---|---|
| `collection.ts` | `CollectionEntry` and `normalise`: how stored or synced collections are cleaned |
| `compare.ts` | `COMPARE_MAX`, `normaliseNames`, `bestIndexes` |
| `graphqlClient.ts`, `dataError.ts` | typed GraphQL over HTTP and the error vocabulary both apps show |
| `queries.ts`, `gql/` | the typed queries; `gql/` is generated from the pokedex-api schema by `yarn codegen` in `packages/pokedex` |

The web app depends on it as a Yarn workspace package; the native app (npm)
through `file:../packages/pokedex-core`, with Metro watching this folder.

```bash
yarn workspace @pokedex/core test       # vitest
yarn workspace @pokedex/core typecheck
```
