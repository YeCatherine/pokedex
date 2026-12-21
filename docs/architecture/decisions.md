# Architecture decisions (Pokédex)

Short records of the decisions behind the current `packages/pokedex` and
`packages/pokedex-api`. Each says what was decided, why, and what it costs.
Later decisions (search, models, streaming, agents, catalogues) have full
records in [docs/adr](../adr/README.md).

1. **Node 24 LTS and Vite instead of Node 16 and Create React App.** CRA is
   unmaintained and Node 16 is end of life; Vite builds in about 3 s instead
   of 9 s and lets current Playwright and Vitest run. Settings first kept
   their `REACT_APP_*` names so deploy configuration did not change; they
   are `VITE_*` now, and the old names still work for one release.
2. **Offline fixtures for every browser test.** 30 synthetic creatures and
   generated artwork served by `e2e/fixtures/server.js`; any request that
   leaves the fixture origin fails the test. Tests never depend on PokeAPI.
3. **A NestJS adapter (`pokedex-api`) in front of PokeAPI**, with timeouts,
   caching that serves stale data during an outage, response validation and
   per-client rate limits, plus a GraphQL endpoint with depth and cost
   limits. The app uses it when `VITE_GRAPHQL_URL` is set; typed
   queries are generated from its schema and checked for drift.
4. **Forma design system as a vendored, checksummed tarball**
   (`vendor/forma-ui-0.2.0.tgz` at the repo root since 2026-12-20; 0.1.1
   before), shared with the other two apps, instead of local styles. Web and
   React Native use the same tarball, and the web app loads only the PokéDex
   brand's tokens (`tokens.pokedex.css`). Upgrades are explicit file changes.
5. **One saved collection, no named lists** (decision S09): the plan's
   "collections" was read as the existing collection; it became a single
   versioned store with cross-tab sync and a one-time migration.
6. **Compare behind a versioned contract** (`src/contracts/compare.ts`),
   shipped as a lazy chunk by default and optionally as a Module Federation
   remote. The remote is contained: timeouts, one retry, an error boundary,
   and a page reload when an earlier attempt still hangs. See
   [compare-remote.md](compare-remote.md) and
   [build-comparison.md](build-comparison.md) (recommendation: lazy chunk).
7. **Installable PWA with predictable upgrades.** API data is network-first
   with a 4 s timeout, artwork cache-first; captures are saved for offline use
   when caught. A new release waits until the person clicks Reload; every tab
   then reloads once and old caches are removed.
