# @monorepo/pokemon-app

The Pokédex web app: React 19, TypeScript, Vite, an installable PWA served
under `/pokedex/`. The product and every page:
[docs/features.md](../../docs/features.md).

```bash
pnpm --filter @monorepo/pokemon-app run start       # dev server, http://localhost:3001/pokedex/
pnpm --filter @monorepo/pokemon-app run build       # type-check, then the production build -> build/
pnpm --filter @monorepo/pokemon-app run test:unit   # Vitest with the coverage gate
pnpm --filter @monorepo/pokemon-app run e2e         # offline Playwright suite against fixtures
```

- Source layout (`src/features/`, `src/shared/`) and the `VITE_*` build
  settings: [docs/development.md](../../docs/development.md#web-source-layout).
- Tests, browser suites and budgets: [docs/testing.md](../../docs/testing.md).
- Compare as a federated remote: [docs/architecture/compare-remote.md](../../docs/architecture/compare-remote.md).
