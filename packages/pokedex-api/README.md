# @monorepo/pokedex-api

A NestJS 10 adapter that sits in front of the PokeAPI REST data source. It exposes the same
`/api/v2/...` routes and response shapes that the Pokédex app already consumes. The app can point
`REACT_APP_POKEAPI_BASE_URL` at this adapter without any code changes.

| Route | Upstream |
|---|---|
| `GET /api/v2/pokemon-species?limit&offset` | `pokemon-species?limit=&offset=` (limit 1–2000, default 20) |
| `GET /api/v2/pokemon-species/:idOrName` | `pokemon-species/:key` |
| `GET /api/v2/pokemon/:idOrName` | `pokemon/:key` |
| `GET /api/v2/move/:idOrName` | `move/:key` |
| `GET /api/v2/evolution-chain/:id` | `evolution-chain/:id` |
| `GET /api/v2/language` | `language?limit=100` |
| `GET /health` | none; this route is not rate limited |

## Behaviour

- **Input:** names are lower-cased and must match `[a-z0-9-]{1,64}`. Anything else gets a 400 before any upstream call is made.
- **Timeouts:** every upstream request is aborted after `UPSTREAM_TIMEOUT_MS` and answered with **504**.
- **Caching:** a validated 200 response is kept in memory for `CACHE_TTL_MS`. Entries are bounded by `CACHE_MAX_ENTRIES` and evicted least-recently-used first. Concurrent identical requests share one upstream call. Failures and malformed bodies are never cached. When a refresh fails because the upstream is down, times out or rate limits, the last valid copy is served for up to `CACHE_STALE_IF_ERROR_MS` after it expired (stale-if-error). A 404 or a malformed body is never hidden behind a stale copy.
- **Malformed responses:** bodies that lack the fields the app reads (stats, abilities, types, moves, localized names, evolution links and so on) are answered with **502** (`error: "malformed"`).
- **Upstream errors:**
  - 404 → **404**
  - 429 → **503**, with the upstream `Retry-After` passed through
  - other non-200 statuses or an unreachable upstream → **502**
- **Rate limiting:** each client IP gets `RATE_LIMIT` requests per `RATE_LIMIT_WINDOW_MS`. The budget is shared across all routes. Once it is used up the adapter answers **429** with `Retry-After`.
- **Caching headers:** success responses send `Cache-Control: public, max-age=300`. Every error sends `no-store`.
- **CORS:** only the origins listed in `CORS_ORIGINS` (comma-separated) are allowed. CORS is off when the list is empty.

## Configuration

| Variable | Default |
|---|---|
| `POKEAPI_UPSTREAM_URL` | `https://pokeapi.co/api/v2/` |
| `UPSTREAM_TIMEOUT_MS` | `5000` |
| `CACHE_TTL_MS` / `CACHE_MAX_ENTRIES` | `3600000` / `500` |
| `CACHE_STALE_IF_ERROR_MS` | `86400000` (24 h) |
| `RATE_LIMIT` / `RATE_LIMIT_WINDOW_MS` | `120` / `60000` |
| `CORS_ORIGINS` | empty (CORS off) |
| `HOST` / `PORT` | `127.0.0.1` / `3100` |

Values must be whole numbers in range: `UPSTREAM_TIMEOUT_MS`, `RATE_LIMIT` and `RATE_LIMIT_WINDOW_MS` are at least 1, the cache settings may be 0 to turn caching off, and `PORT` is 0–65535. An empty value means the default. Anything else stops the start-up with an error naming the variable.

## Commands

```bash
yarn workspace @monorepo/pokedex-api test        # unit + HTTP contract tests, no network
yarn workspace @monorepo/pokedex-api typecheck
yarn workspace @monorepo/pokedex-api build       # -> dist/
yarn workspace @monorepo/pokedex-api start       # node dist/main.js
```

To run it fully offline against the Pokédex fixtures:

```bash
yarn workspace @monorepo/pokemon-app e2e:build
PORT=5208 yarn workspace @monorepo/pokemon-app e2e:serve
PORT=5209 POKEAPI_UPSTREAM_URL=http://127.0.0.1:5208/api/v2/ yarn workspace @monorepo/pokedex-api start
```

## Runtime choice

The package runs on the workspace's **Node 24** (`.nvmrc`), with one `yarn install --frozen-lockfile` for every package.
It was written while the workspace was still on Node 16, which is why the versions are what they are:

- **NestJS 10** was the newest major that supported Node 16 (NestJS 11 needs Node 20).
- `@nestjs/*` is pinned to **10.4.16**. Releases 10.4.17 and later add `file-type@20`, which requires Node 18, and Yarn 1
  refused to install it.
- The HTTP platform is **Express**. `@nestjs/platform-fastify` 10.4.x pulls in `cookie@1`, which also required Node 18.

On Node 24 these constraints no longer apply. Moving to a newer NestJS is a separate, explicit upgrade.

- The contract tests inject requests in-process with `light-my-request` and open no sockets. An earlier version
  used supertest's ephemeral ports, and on a busy machine another process answered some of those requests, which
  made the tests flaky.
