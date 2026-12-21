# syntax=docker/dockerfile:1.7
# Pokédex web app: the Vite build served by nginx (non-root) with the SPA
# fallback, security headers, and the API proxied on the same origin.
# Build context: the repository root.
#   docker build -f packages/pokedex/Dockerfile -t pokedex-web .
# Ignore rules: packages/pokedex/Dockerfile.dockerignore (BuildKit).
# The REACT_APP_* settings are baked in at build time; the defaults below are
# the offline stack (fixture catalogue art, API on the same origin).

ARG NODE_IMAGE=node:24.14.1-alpine3.22
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.29-alpine

FROM ${NODE_IMAGE} AS build
ENV CI=true \
    CYPRESS_INSTALL_BINARY=0 \
    npm_config_store_dir=/pnpm/store
RUN corepack enable pnpm
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY vendor ./vendor
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --offline --filter "@monorepo/pokemon-app..."
ARG BUILD_ID=""
ARG GRAPHQL_URL=/graphql
ARG POKEAPI_BASE_URL=/api/v2/
ARG SPRITE_BASE_URL=/sprites/pokemon
ARG LOGO_URL=/fixtures/logo.svg
ARG VISUAL_INDEX_URL=/fixtures/visual-index.json
ARG DROPS=1
# The Ops page (1 on, 0 off). Off when OPS_TOKEN closes /ops/summary to visitors.
ARG OPS=1
# Nearby map tiles and place search; empty: OpenStreetMap. Set with ENV, not on the RUN
# line, because csp.mjs needs them too: the CSP allows exactly the origins the bundle uses.
ARG MAP_TILE_URL=""
ARG GEOCODER_URL=""
ENV REACT_APP_MAP_TILE_URL="${MAP_TILE_URL}" \
    REACT_APP_GEOCODER_URL="${GEOCODER_URL}"
RUN PUBLIC_BASE=/ \
    BUILD_PATH=/out \
    GENERATE_SOURCEMAP=false \
    REACT_APP_BUILD_ID="${BUILD_ID}" \
    REACT_APP_GRAPHQL_URL="${GRAPHQL_URL}" \
    REACT_APP_POKEAPI_BASE_URL="${POKEAPI_BASE_URL}" \
    REACT_APP_SPRITE_BASE_URL="${SPRITE_BASE_URL}" \
    REACT_APP_LOGO_URL="${LOGO_URL}" \
    REACT_APP_VISUAL_INDEX_URL="${VISUAL_INDEX_URL}" \
    REACT_APP_DROPS="${DROPS}" \
    REACT_APP_OPS="${OPS}" \
    pnpm --filter @monorepo/pokemon-app run build \
 && node deploy/web/csp.mjs /out /out-security-headers.conf

FROM ${NGINX_IMAGE} AS runtime
COPY deploy/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /out-security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /out /usr/share/nginx/html
# nginx-unprivileged's own user (uid 101); files stay root-owned and read-only to it.
USER 101
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
