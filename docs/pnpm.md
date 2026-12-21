# Workspace migration

Node 24.14.1 and pnpm 10.33.0 are pinned in the root manifest. Start from the repository root with a fresh checkout. If reusing a checkout, stop dev servers and move aside old root and packages/* node_modules directories first. Keep local data and uncommitted changes.

```sh
nvm install
nvm use
corepack enable pnpm
pnpm install --frozen-lockfile
pnpm check:scripts
pnpm --filter @monorepo/pokemon-app run build
```

The workspace covers packages/*: the web app, the API and the shared core (the template examples were removed). Use `pnpm --filter @monorepo/pokemon-app run start` for the web app alone. Replace the filter with @monorepo/pokedex-api for the gateway or @pokedex/core for shared tests. Run `pnpm -r list --depth -1` to see members. Nx 24 (nx.json) runs the root build, test, typecheck and lint across these packages and the projects outside the workspace; `pnpm exec nx show projects` lists all eight.

The single pnpm-lock.yaml replaces the Yarn Classic lockfiles and the nested GraphQL example lockfile. Each package declares its own ESLint 9. Keep installation scripts restricted to reviewed packages in pnpm-workspace.yaml. Browser tests use Playwright; install Chromium with `pnpm --filter @monorepo/pokemon-app run e2e:install`.

Mobile, desktop and services/search/inbrowser have independent npm lockfiles. Run `npm ci` inside each when needed. The Expo app consumes the shared source via a file link. Install the root workspace before building the desktop web bundle. Python and Rust retain uv and Cargo. Each of these has a project.json, so Nx runs their targets with their own tools.

For rollback, use a clean checkout of the pre-migration revision with its original workflow files and manifests. Enable Yarn Classic 1.22.19 with Corepack and run `yarn install --frozen-lockfile` there. Pre-migration Pages releases need the workflow from that revision. The migration does not change application data.
