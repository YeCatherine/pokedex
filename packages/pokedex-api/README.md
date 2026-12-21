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

## GraphQL

`POST /graphql` (JSON body `{ query, variables, operationName }`) serves a typed catalog and detail API, defined in
[`src/graphql/schema.graphql`](src/graphql/schema.graphql):

```graphql
query Catalog($after: String) {
  species(first: 50, after: $after) {
    totalCount
    edges { cursor node { id name } }
    pageInfo { hasNextPage endCursor }
  }
}

query Detail($name: String!) {
  pokemon(name: $name) {
    id name types stats { name baseStat }
    species { names { language name } evolutionChainId }
  }
}
```

- **Pagination:** `species(first, after)` follows opaque cursors, or `species(first, offset)` jumps to a position. Not both; `first` is 1–100.
- **Several Pokémon at once:** `pokemons(names: [...])` takes up to 50 names or ids and answers in the same order, `null` for unknown names. The app uses it to load the types of a page of cards in one request instead of one request per card.
- **Errors:** a failed field is `null` and listed in `errors` with `extensions.code`: `UPSTREAM_TIMEOUT`, `UPSTREAM_UNAVAILABLE`, `UPSTREAM_RATE_LIMITED`, `UPSTREAM_MALFORMED`, `BAD_USER_INPUT` or `INTERNAL_SERVER_ERROR` (no internal details). The rest of the response is still returned, so a Pokémon whose species read failed comes back with `species: null` and one error. An unknown Pokémon is `null` without an error.
- **Batching:** `pokemons(names)` and nested reads (`Species.pokemon`, `Pokemon.species`) go through per-request DataLoaders: at most `GRAPHQL_BATCH_SIZE` keys per batch and at most that many upstream reads in flight per request, repeated keys read once. PokeAPI has no batch endpoint, so a batch is a bounded set of single cached reads.
- **Query limits,** checked before anything runs: at most 5 root fields, at most 10 levels of nesting (introspection included), and at most 201 upstream reads in the worst case. That is one full page with each node's Pokémon and species. `species(first)` multiplies everything selected under it by its page size, and `pokemons(names)` by its number of names. A page size passed as a variable counts as 100, and a name list passed as a variable counts as 50.
- **Request errors** (no query, syntax or validation errors, a query over the limits) are HTTP 400 with `errors` only. Executed operations are HTTP 200.
- Responses are `Cache-Control: no-store`. GraphQL requests count against the same per-client rate limit as the REST routes, and upstream reads go through the same cache.

## Streaming search answers

`POST /search/stream` (`{ "q", "first"?, "filter"? }`) returns server-sent
events from the search service's `/search/stream`, in the same camelCase
shape as the GraphQL `search` field:

- `hits`: the search result at once (`answerStatus: "pending"`), with `traceId`.
- `delta`: `{ text }`, the next characters of the draft answer.
- `final`: `{ answer, answerStatus }`, the checked answer. The draft is
  replaced by it; if the model's text failed the grounding check it is the
  facts answer.

A bad request is a 400 and an unreachable service a 503, both before any
event. If the service drops after the hits were sent, the stream ends with
`final` and `answerStatus: "unavailable"`. When the browser closes the
connection the request to the service is aborted, so the model stops
generating (`test/search-stream.disconnect.spec.ts`, over a real socket).
Two limits apply to each wait for the next piece, never to the whole answer:
`SEARCH_TIMEOUT_MS` until the hits arrive (late hits are a 503 with
`SEARCH_TIMEOUT`), then `SEARCH_ANSWER_TIMEOUT_MS` while the model writes,
because a local model can need seconds to load before its first word
(`test/search-stream.timeout.spec.ts`). The caller's `traceparent` is continued.

## Bring your own catalogue

The routes under `/catalogues` relay the search service's uploads
(services/search, [docs/custom-catalogue.md](../../docs/custom-catalogue.md)):

| Route | Body | Answer |
|---|---|---|
| `POST /catalogues` | `{ name, content, format?, mapping? }` (the file as text) | 201: id, `mapping`, `errors` (row, column, message, skipped or kept), `errorCount`, `limits` |
| `GET /catalogues/:id` | | the same summary |
| `POST /catalogues/:id/search` | `{ q, first?, answer? }` | hits with their row `fields`, the understood `filter`, `facets`, the answer |
| `POST /catalogues/:id/search/stream` | `{ q, first? }` | server-sent events `hits`, `delta`, `final`, as `/search/stream` |

Uploads have their own JSON body limit (twice `CATALOGUE_MAX_BYTES`, for
escaping) instead of the default 100 kB; a file over `CATALOGUE_MAX_BYTES`
(default and maximum 1,000,000) is a 413 `{ code: "too_large", message }`
before the service is called, readable cross-origin. Bad input is a 400
`{ code, message }`; the service's 404, 413 and 422 pass through as they
are; an unreachable service is a 503. Column names are the customer's own
and are never camel-cased. Uploads wait up to `CATALOGUE_TIMEOUT_MS`
(15 s); searches and streams use the search timeouts.

**One namespace per client.** Every `/catalogues` response carries the
caller's opaque client id in `X-Pokedex-Client` (exposed to CORS callers). A
client that sends it back in the same header keeps its catalogues from any
address; one that sends none, or an id this server did not sign, acts as
the id of its own address. The search service only sees a hash of the id
(`x-catalogue-owner`) and answers 404 for another client's catalogue. Ids
are signed with `CLIENT_ID_SECRET` (random per process when empty, so ids
change on restart, as the in-memory catalogues do anyway). Uploads have a
tighter limit of their own: `CATALOGUE_UPLOAD_LIMIT` (10) a minute per
client, then **429** with `Retry-After-upload`. Design and what is left:
[ADR 0011](../../docs/adr/0011-catalogues-per-client.md).

## Ops summary

`GET /ops/summary` is what the web app's Ops page reads: is the AI working,
how fast, how often it falls back to the facts answer and what it costs.

- `api`: this process's own numbers since it started: requests by route
  (`rest`, `graphql`, `search`, `catalogues`, `agent`) and status class, the
  cache hit rate of upstream reads, rate-limit rejections (429), upstream
  failures by kind (a 404 is an answer, not a failure), search timeouts and
  unreachable search, and p50/p95 latency of the newest 500 requests, all
  and by route. `/health` and `/ops` themselves are not counted.
- `search`: the search service's `GET /metrics/summary` (latency per
  stage, fallback, grounded and error rates, tokens, cost per request) in
  camelCase, with `status` `ok`, `not-configured` or `unavailable`.
  The API's own numbers are returned either way; the service gets 1 s.
  One read is shared by every request for `OPS_SEARCH_CACHE_MS` (1.5 s),
  so polling this route costs the search service at most one call per
  window.

Aggregates only (no paths with names, questions or client addresses) and
`Cache-Control: no-store`. It does not spend the client's `RATE_LIMIT`
budget, so an open Ops page never uses it up, but it has a light limit of
its own: `OPS_RATE_LIMIT` (120) a minute per client, so three tabs polling
every 5 s from one address stay under it, then **429** with `Retry-After`
(and `Retry-After-ops`) (`test/ops.spec.ts`). Every throttled 429 carries the
standard `Retry-After`, uploads included.

**Who may read it.** The summary shows model names, token costs and error
rates. Locally and in a demo it is open. In production, either keep `/ops`
off the public proxy (serve it on an internal network only), or set
`OPS_TOKEN`: every request then needs `Authorization: Bearer <OPS_TOKEN>`
and gets **401** `{ code: "unauthorized", message }` without it. The web
app's Ops page does not send a token, so with `OPS_TOKEN` set it is read
through an internal proxy that adds the header, or with `curl`.

## Behaviour

- **Input:** names are lower-cased and must match `[a-z0-9-]{1,64}`. Anything else gets a 400 before any upstream call is made.
- **Timeouts:** every upstream request is aborted after `UPSTREAM_TIMEOUT_MS` and answered with **504**.
- **Caching:** a validated 200 response is kept in memory for `CACHE_TTL_MS`. Entries are bounded by `CACHE_MAX_ENTRIES` and evicted least-recently-used first. Concurrent identical requests share one upstream call. Failures and malformed bodies are never cached. When a refresh fails because the upstream is down, times out or rate limits, the last valid copy is served for up to `CACHE_STALE_IF_ERROR_MS` after it expired (stale-if-error). A 404 or a malformed body is never hidden behind a stale copy.
- **Stale answers are marked and quick:** a REST response built from a stale copy carries `Cache-Control: no-store`, `X-Cache: stale` and `Age` (seconds since the copy was fetched), so no downstream cache keeps it as fresh. With a copy at hand, a caller waits at most `UPSTREAM_STALE_TIMEOUT_MS` for the refresh; after that the copy is served and the refresh keeps running in the background, updating the cache if it lands. After an outage on a path that has a copy, the copy is served without asking the upstream for `UPSTREAM_FAILURE_BACKOFF_MS`. With no copy, every request still goes upstream and waits for its answer or `UPSTREAM_TIMEOUT_MS`. GraphQL responses are always `no-store`.
- **Malformed responses:** bodies that lack the fields the app reads (stats, abilities, types, moves, localized names, evolution links and so on) are answered with **502** (`error: "malformed"`).
- **Upstream errors:**
  - 404 → **404**
  - 429 → **503**, with the upstream `Retry-After` passed through
  - other non-200 statuses or an unreachable upstream → **502**
- **Rate limiting:** each client IP gets `RATE_LIMIT` requests per `RATE_LIMIT_WINDOW_MS`. The budget is shared across all routes. Once it is used up the adapter answers **429** with `Retry-After`. Behind a proxy, set `TRUST_PROXY_HOPS` to the number of proxies (1 behind the compose nginx): the client IP is then read from the `X-Forwarded-For` entries they add, so every browser gets its own bucket instead of sharing the proxy's. Leave it at 0 when clients connect directly, or a client could pick its own address with that header.
- **Read budget (GraphQL):** a request count alone would let one query that reads 200 resources upstream cost the same as one that reads one. So each client IP also has `READ_BUDGET` upstream reads per `RATE_LIMIT_WINDOW_MS`, and every query is charged its worst-case estimate (the same estimate that rejects queries above 201 reads; a list of names given as a variable counts 50). Over budget: **429** with `Retry-After`, nothing is read.
- **Upstream budget:** the whole server sends at most `UPSTREAM_BUDGET` requests to PokeAPI per `UPSTREAM_BUDGET_WINDOW_MS`, however many clients there are. Past it, reads fail as `rate_limited` (or serve a stale copy when one exists).
- **Search:** `search(q, first)` forwards a natural-language question to the search service (`services/search`) with a time limit and returns its hits, the filter it understood and a `traceId`. The adapter continues the caller's W3C `traceparent` (or starts a trace) and passes a child span id downstream, so the search service's spans land in the same trace. The adapter itself does not export spans yet.
- **Not-found cache:** a 404 from PokeAPI is remembered for `NOT_FOUND_TTL_MS`, so repeated lookups of names that do not exist never reach it.
- **Caching headers:** success responses send `Cache-Control: public, max-age=300`. Every error sends `no-store`.
- **CORS:** only the origins listed in `CORS_ORIGINS` (comma-separated) are allowed, for GET and for the JSON POST to `/graphql` (preflights are cached 10 minutes). CORS is off when the list is empty.

## Configuration

| Variable | Default |
|---|---|
| `POKEAPI_UPSTREAM_URL` | `https://pokeapi.co/api/v2/` |
| `UPSTREAM_TIMEOUT_MS` | `5000` |
| `CACHE_TTL_MS` / `CACHE_MAX_ENTRIES` | `3600000` / `500` |
| `CACHE_STALE_IF_ERROR_MS` | `86400000` (24 h) |
| `UPSTREAM_STALE_TIMEOUT_MS` / `UPSTREAM_FAILURE_BACKOFF_MS` | `300` / `10000` |
| `RATE_LIMIT` / `RATE_LIMIT_WINDOW_MS` | `120` / `60000` |
| `TRUST_PROXY_HOPS` | `0` (0–5; 1 behind the compose nginx) |
| `CATALOGUE_UPLOAD_LIMIT` | `10` (catalogue uploads per client per minute) |
| `CLIENT_ID_SECRET` | empty: a random secret per process signs the catalogue client ids |
| `READ_BUDGET` | `600` |
| `UPSTREAM_BUDGET` / `UPSTREAM_BUDGET_WINDOW_MS` | `1200` / `60000` |
| `NOT_FOUND_TTL_MS` | `60000` (0 turns it off) |
| `SEARCH_SERVICE_URL` | empty: the `search` field answers SEARCH_UNAVAILABLE; e.g. `http://127.0.0.1:5310` (services/search) |
| `SEARCH_TIMEOUT_MS` | `2000` |
| `SEARCH_ANSWER_TIMEOUT_MS` | `20000` (streamed answers: longest wait for the model's next piece) |
| `GRAPHQL_BATCH_SIZE` | `10` (1–100) |
| `OPS_RATE_LIMIT` | `120` (GET /ops/summary per client per minute) |
| `OPS_SEARCH_CACHE_MS` | `1500` (0–60000; 0 reads the search service on every request) |
| `OPS_TOKEN` | empty: `/ops/summary` is open; set it to require `Authorization: Bearer <token>` |
| `CORS_ORIGINS` | empty (CORS off) |
| `HOST` / `PORT` | `127.0.0.1` / `3100` |

Values must be whole numbers in range: `UPSTREAM_TIMEOUT_MS`, `UPSTREAM_STALE_TIMEOUT_MS`, `RATE_LIMIT` and `RATE_LIMIT_WINDOW_MS` are at least 1, `UPSTREAM_FAILURE_BACKOFF_MS` may be 0 to turn the backoff off, the cache settings may be 0 to turn caching off, and `PORT` is 0–65535. An empty value means the default. Anything else stops the start-up with an error naming the variable.

## Commands

```bash
pnpm --filter @monorepo/pokedex-api run test        # unit + HTTP contract tests, no network
pnpm --filter @monorepo/pokedex-api run typecheck
pnpm --filter @monorepo/pokedex-api run build       # -> dist/
pnpm --filter @monorepo/pokedex-api run start       # node dist/main.js
```

To run it fully offline against the Pokédex fixtures:

```bash
pnpm --filter @monorepo/pokemon-app run e2e:build
PORT=5208 pnpm --filter @monorepo/pokemon-app run e2e:serve
PORT=5209 POKEAPI_UPSTREAM_URL=http://127.0.0.1:5208/api/v2/ pnpm --filter @monorepo/pokedex-api run start
```

## Runtime choice

The package runs on the workspace's **Node 24** (`.nvmrc`), with one `pnpm install --frozen-lockfile` for every package.
It was written while the workspace was still on Node 16, which is why the versions are what they are:

- **NestJS 10** was the newest major that supported Node 16 (NestJS 11 needs Node 20).
- `@nestjs/*` is pinned to **10.4.16**. Releases 10.4.17 and later add `file-type@20`, which requires Node 18, and Yarn 1
  refused to install it.
- The HTTP platform is **Express**. `@nestjs/platform-fastify` 10.4.x pulls in `cookie@1`, which also required Node 18.

On Node 24 these constraints no longer apply. Moving to a newer NestJS is a separate, explicit upgrade.

- The contract tests inject requests in-process with `light-my-request` and open no sockets. An earlier version
  used supertest's ephemeral ports, and on a busy machine another process answered some of those requests, which
  made the tests flaky.

## Health

- `GET /health`: liveness; the process answers.
- `GET /health/ready`: readiness of the services behind the gateway. Each
  configured service (`SEARCH_SERVICE_URL`, `DROPS_SERVICE_URL`) is probed
  at its own `/health` with a 1 s limit. `status` is `ok` when every
  configured service answers 200 and `degraded` otherwise; the response
  stays 200 because the catalogue keeps working without them. A service
  that is not configured is reported with `configured: false`. Never cached.

```json
{"status":"ok","dependencies":{"search":{"configured":true,"ok":true,"latencyMs":1},"drops":{"configured":true,"ok":true,"latencyMs":0}}}
```
