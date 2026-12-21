# syntax=docker/dockerfile:1.7
# Offline catalogue: the PokeAPI-shaped fixture server with the 30 invented
# creatures and their generated art (packages/pokedex/e2e/fixtures/server.js).
# It is the api's default upstream, so the stack needs no internet access.
# Build context: the repository root.
#   docker build -f deploy/catalogue/Dockerfile -t pokedex-catalogue .
# Single stage on purpose: the server is plain Node with no dependencies to build.

ARG NODE_IMAGE=node:24.14.1-alpine3.22

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=5203
WORKDIR /app/packages/pokedex
COPY packages/pokedex/e2e/fixtures ./e2e/fixtures
COPY packages/pokedex/scripts/visualIndex.cjs ./scripts/visualIndex.cjs
COPY packages/pokedex/scripts/speciesNames.cjs ./scripts/speciesNames.cjs
USER node
EXPOSE 5203
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:5203/api/v2/pokemon-species?limit=1" || exit 1
CMD ["node", "e2e/fixtures/server.js"]
