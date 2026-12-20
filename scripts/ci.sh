#!/usr/bin/env bash
# CI for the Pokédex web app and its API, from a fresh checkout.
# Runs locally and in .github/workflows/ci.yml with the same steps.
# Data: offline fixtures only (no PokeAPI, no database); every e2e server
# binds 127.0.0.1 and is started and stopped by Playwright.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { echo; echo "::group::$1"; shift; "$@"; echo "::endgroup::"; }

step "install (frozen lockfile)" yarn install --frozen-lockfile --non-interactive
step "package scripts resolve" yarn -s check:scripts

cd packages/pokedex-api
step "api: typecheck" yarn -s typecheck
step "api: unit and contract tests" yarn -s test --ci
cd ../pokedex
step "web: lint (errors fail; 6 known hook-deps warnings)" npx eslint src
step "web: typecheck (incl. GraphQL codegen drift)" yarn -s typecheck
step "web: unit" npx vitest run src
step "web: fixture sprite PNG for every creature" node scripts/render-fixture-sprites.mjs --check
step "web: bench helpers" yarn -s test:bench
step "web: browsers" npx playwright install chromium
step "web: e2e (two release builds, offline fixtures)" bash -c 'yarn -s e2e:build && npx playwright test'
step "web: e2e against the federated Compare remote" yarn -s e2e:remote
step "web: e2e against the API adapter (REST + GraphQL)" yarn -s e2e:adapter
cd ../../mobile
step "mobile: install (npm lockfile)" npm ci --no-audit --no-fund
step "mobile: typecheck" npm run -s typecheck
step "mobile: lint" npm run -s lint
step "mobile: unit" npm test --silent
echo; echo "CI passed"
