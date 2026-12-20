---
name: backend-development
description: Maintain NestJS endpoints, GraphQL contracts and upstream fault handling.
---

# Backend development

Read packages/pokedex-api/README.md and src/graphql/schema.graphql there. Trace validation, timeout, cache and degraded behavior through the adapter. Add contract cases for malformed responses and upstream failures.

From packages/pokedex-api run `pnpm typecheck` and `pnpm test --ci`. For schema changes run `pnpm codegen` from packages/pokedex and inspect the generated core diff. Run `pnpm typecheck` and `pnpm e2e:adapter` there. Record compatibility for existing web and native queries.
