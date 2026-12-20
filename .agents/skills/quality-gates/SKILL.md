---
name: quality-gates
description: Plan and verify builds, unit and integration tests, coverage, E2E and visual comparisons.
---

# Quality gates

Review scripts/ci.sh, affected tests and baseline failures first. Run `pnpm check:scripts`, `pnpm build` and `bash scripts/ci.sh` from the root. CI includes mobile npm installation. In packages/pokedex run `pnpm test:unit` for coverage and `pnpm e2e:build:current` before `pnpm test:visual`. Inspect coverage/index.html and test-results/visual/report.json. Review actual and diff images against the approved OS baselines. Never accept snapshots automatically.

Record scope, commands, durations, gaps and regression improvements in .tasks/. With Jellybot, copy docs/quality-gates.yaml to .jellybot/manifest.yaml on first setup or merge its gates into existing settings. Update the test-review path for the task. Bootstrap the installed plugin, run `node "$JELLYBOT_ROOT/scripts/gates.mjs" run` and `node "$JELLYBOT_ROOT/scripts/gates.mjs" check --completion` on the clean final commit. Report blocked gates individually.
