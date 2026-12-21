# ADR 0008: Every test runs on offline fixtures; leaving the fixture origin fails the test

Status: accepted, 2026-12-15

## Context

Tests that read PokeAPI are slow, flaky and impolite to a free API, and
they cannot exercise outages. Real species names and artwork are also not
ours to commit. Evals need a catalogue whose answers are known.

## Options

1. Live PokeAPI in tests.
2. Recorded HTTP cassettes.
3. A fixture server with an invented, PokeAPI-shaped catalogue and
   generated artwork, plus a network guard in every browser test.

## Decision

Option 3. `e2e/fixtures/server.js` serves 30 invented creatures (Ripplet,
Fernlynx, Cloudseal, …) with generated SVG/PNG artwork, the production
build, a GitHub Pages mode without SPA fallback, fault injection
(`FIXTURE_FAULTS=1`) and a per-context "network down" cookie. The
Playwright `test` fixture aborts and fails any request to another origin.
The search service, drops service, Maestro flows and `pnpm dev:offline` use
the same catalogue. Live data is opt-in (`pnpm dev`, `pnpm stack --live`).

## Trade-offs

- Gains: the full browser suite runs with no internet; outages and upgrade
  paths are testable on purpose; eval answers are computed from a known
  corpus by a separate script, so the service cannot grade itself.
- Costs: fixtures must keep up with PokeAPI's shape (the API's response
  validation catches drift in live runs, not in tests). Some numbers differ
  between the fixture catalogue and the real one, so both are reported
  where it matters (Describe recall).

## Consequences

A new endpoint the app reads needs a fixture route first. Live-data checks
are separate and named as such.

## Implemented in

- `packages/pokedex/e2e/fixtures/server.js`, `creatures.js`, `art.js`, `offline.ts`
- `packages/pokedex/e2e/fixtures/test.ts` (network guard), `adapter-test.ts` (two allowed origins)
- `packages/pokedex/playwright.config.ts` and the other `playwright.*.config.ts`
- `mobile/scripts/serve-fixtures.sh`, `scripts/stack.mjs`, `scripts/dev.mjs --offline`
