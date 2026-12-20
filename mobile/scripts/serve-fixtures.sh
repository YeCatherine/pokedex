#!/usr/bin/env bash
# The Pokédex API (packages/pokedex-api) on the offline fixture creatures,
# for the native app and its Maestro flows. Never contacts the network.
#   FIXTURE_PORT=5231 API_PORT=5232 bash mobile/scripts/serve-fixtures.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
fixture_port="${FIXTURE_PORT:-5231}"
api_port="${API_PORT:-5232}"
pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT
trap 'exit 0' TERM INT
[ -f packages/pokedex-api/dist/main.js ] || pnpm --filter @monorepo/pokedex-api run build
PORT="$fixture_port" node packages/pokedex/e2e/fixtures/server.js &
pids+=($!)
POKEAPI_UPSTREAM_URL="http://127.0.0.1:$fixture_port/api/v2/" PORT="$api_port" HOST=127.0.0.1 \
  RATE_LIMIT=100000 node packages/pokedex-api/dist/main.js &
pids+=($!)
wait
