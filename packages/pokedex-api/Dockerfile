# syntax=docker/dockerfile:1.7
# Pokédex API gateway (NestJS: REST + GraphQL). Build context: the repository root.
#   docker build -f packages/pokedex-api/Dockerfile -t pokedex-api .
# Ignore rules: packages/pokedex-api/Dockerfile.dockerignore (BuildKit).

ARG NODE_IMAGE=node:24.14.1-alpine3.22

FROM ${NODE_IMAGE} AS build
ENV CI=true \
    CYPRESS_INSTALL_BINARY=0 \
    npm_config_store_dir=/pnpm/store
RUN corepack enable pnpm
WORKDIR /repo
# Fetch the lockfile's packages once; the layer is reused until the lockfile changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY vendor ./vendor
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --offline --filter "@monorepo/pokedex-api..." \
 && pnpm --filter @monorepo/pokedex-api run build \
 && pnpm --filter @monorepo/pokedex-api deploy --prod --legacy /out

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3100
WORKDIR /app
# Production dependencies and the compiled server only; owned by root, read by "node".
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /repo/packages/pokedex-api/dist ./dist
USER node
EXPOSE 3100
HEALTHCHECK --interval=15s --timeout=3s --start-period=15s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3100/health || exit 1
CMD ["node", "dist/main.js"]
