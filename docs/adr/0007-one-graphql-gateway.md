# ADR 0007: One gateway (pokedex-api) in front of every backend

Status: accepted, 2026-12-15

## Context

Clients need the public PokeAPI catalogue, the Python search service, the
Rust drops service and the Ops numbers. PokeAPI is free and rate-sensitive;
a GraphQL query with aliases can fan out into hundreds of upstream reads.
Each client talking to each backend would mean several origins, CORS, and
retry and trace logic written three times (web, Expo, desktop).

## Options

1. Clients call PokeAPI and each service directly.
2. A gateway per backend.
3. One NestJS gateway with a GraphQL schema for reads and a few REST
   endpoints for streams, health and Ops.

## Decision

Option 3. `packages/pokedex-api` owns the schema (`species`, `pokemon`,
`search`, `describe`, `dropsNearby`, `catchDrop`, …) and every upstream
call: timeouts, caching that serves stale data during an outage, response
validation, per-client budgets charged by estimated upstream reads, a
server-wide upstream cap, at most 5 root fields and 201 upstream reads per
operation, and `traceparent` to every service. Typed client code is
generated from the schema into `@pokedex/core` and the typecheck fails when
it is stale. `/health/ready` probes search and drops; `/ops/summary`
merges the gateway's counters with the search service's metrics.

## Trade-offs

- Gains: one origin for browsers (no CORS in deploy: nginx proxies it);
  one place for limits, caching and traces; web and Expo share generated
  queries.
- Costs: one more hop (cache hits offset it: 47.8% hit rate in the
  recorded Ops run). Streams are REST, not GraphQL
  ([ADR 0002](0002-sse-streaming-through-the-gateway.md)). The gateway is a
  single point of failure; deploy runs it with a health check and restart
  policy.

## Consequences

New backends are added behind the gateway, never called by clients. Builds
without `REACT_APP_GRAPHQL_URL` use REST to PokeAPI directly and lose the
AI features.

## Implemented in

- `packages/pokedex-api/src/graphql/schema.graphql`, `resolvers.ts`, `loaders.ts`, `limits.ts`, `graphql.service.ts`
- `packages/pokedex-api/src/budget.ts`, `upstream/`, `health/`, `ops/ops.controller.ts`
- `packages/pokedex/codegen.ts` → `packages/pokedex-core/src/gql/` (generated, never hand-edited)
- [packages/pokedex-api/README.md](../../packages/pokedex-api/README.md)
