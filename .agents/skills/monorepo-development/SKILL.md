---
name: monorepo-development
description: Change workspace dependencies, scripts, CI or build tooling.
---

# Monorepo development

Run `pnpm -r list --depth -1` and inspect pnpm-workspace.yaml. Use workspace:* for local dependencies and `pnpm --filter <name> add <dependency>` for external ones. Keep the shared lockfile at the root. Inspect changes to integrity hashes, peer warnings and lifecycle scripts.

Check `pnpm install --frozen-lockfile`, `pnpm check:scripts` and `pnpm build`. For changes to shared logic run core tests and both clients. Record the affected packages and any platform-specific checks left open.
