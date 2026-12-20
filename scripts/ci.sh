#!/usr/bin/env bash
# CI for the Pokédex web app and its API, from a fresh checkout.
# Runs locally and in .github/workflows/ci.yml with the same steps.
# Data: offline fixtures only (no PokeAPI, no database); every e2e server
# binds 127.0.0.1 and is started and stopped by Playwright.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { echo; echo "::group::$1"; shift; "$@"; echo "::endgroup::"; }

step "install (frozen lockfile)" pnpm install --frozen-lockfile
step "package scripts resolve" pnpm --silent run check:scripts

step "REST example: lint and tests" pnpm run verify:rest
step "REST example: production build" pnpm --filter @monorepo/pokedex-rest run build
step "core: typecheck" pnpm --filter @pokedex/core run typecheck
step "shared core" pnpm --filter @pokedex/core run test
cd packages/pokedex-api
step "api: typecheck" pnpm --silent run typecheck
step "api: unit and contract tests" pnpm --silent run test --ci
cd ../pokedex
step "web: lint (errors fail; 6 known hook-deps warnings)" pnpm exec eslint src
step "web: typecheck (incl. GraphQL codegen drift)" pnpm --silent run typecheck
step "web: unit" pnpm exec vitest run src
step "web: fixture sprite PNG for every creature" node scripts/render-fixture-sprites.mjs --check
step "web: bench helpers" pnpm --silent run test:bench
step "web: browsers" pnpm exec playwright install chromium
step "web: e2e (two release builds, offline fixtures)" bash -c 'pnpm --silent run e2e:build && pnpm exec playwright test'
step "web: e2e against the federated Compare remote" pnpm --silent run e2e:remote
step "web: e2e against the API adapter (REST + GraphQL)" pnpm --silent run e2e:adapter
cd ../../mobile
step "mobile: install (npm lockfile)" npm ci --no-audit --no-fund
step "mobile: typecheck" pnpm --silent run typecheck
step "mobile: lint" pnpm --silent run lint
step "mobile: unit" pnpm --silent run test
echo; echo "CI passed"
