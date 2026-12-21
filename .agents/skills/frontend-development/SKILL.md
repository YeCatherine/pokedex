---
name: frontend-development
description: Implement or review web routes, accessibility, Compare and Forma components.
---

# Frontend development

Start in packages/pokedex/src. Reuse shared/ui, shared/layout and Forma tokens; feature code lives in features/<feature>. Inspect focus, keyboard navigation and accessible names alongside loading, empty, error and offline states. Keep shared calculations in @pokedex/core.

From packages/pokedex run `pnpm typecheck`, `pnpm test:unit` and `pnpm e2e`. Run `pnpm test:visual` against the fixture build. For Compare changes include `pnpm e2e:remote` and check the local fallback. Report both viewport results and any differences.
