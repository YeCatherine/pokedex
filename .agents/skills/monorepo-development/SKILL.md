---
name: monorepo-development
description: Change workspace dependencies, scripts, CI or build tooling.
---

# Monorepo development

Run `pnpm exec nx show projects` and inspect nx.json, pnpm-workspace.yaml and each project.json. Tag every new project with type:* and platform:_; scripts/workspace.test.mjs enforces the dependency rules. Use workspace:_ for local dependencies and `pnpm --filter <name> add <dependency>` for external ones. Keep the shared lockfile at the root. Inspect changes to integrity hashes, peer warnings and lifecycle scripts.

Check `pnpm install --frozen-lockfile`, `pnpm check:scripts`, `pnpm affected` and `pnpm build`. For changes to shared logic run core tests and both clients. Record the affected packages and any platform-specific checks left open.
