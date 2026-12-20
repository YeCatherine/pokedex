# pnpm and AI onboarding

Baseline on feat/pokedex-platform used Node 24.14.1, Yarn Classic and Lerna across packages/*. Registry lookup found no registered project or compatibility metadata. Scope comes from tracked manifests, CI and docs. Mobile, desktop and the browser embedding tool own separate npm installs. Keep their lockfiles and exercise the shared core and desktop web build. Risks include undeclared dependencies, changed binary resolution, script failures and stale guidance.

Verify frozen installation, script references and agent discovery, production builds, core and API contract tests, web coverage and Playwright fixture, federation and API journeys. Compare existing desktop and phone baselines. Preserve coverage and visual reports. No UI changes or baseline updates planned.

## Observations

The old checker skipped most fenced commands after a Mermaid block. Requiring shell fences restored 33 README cases. Added 10 Node checks for toolchain, workspace lockfile ownership, linked playbooks and equivalent role permissions and instructions. The missing migration document failed the link check before the guide was added. The resulting checks took 50 ms.

During migration, pnpm run verify:tests passed in the shared checkout with 30 core (267 ms), 164 API (3.41 s), 11 benchmark (47 ms), 173 web (3.10 s) and 8 mobile (232 ms) tests. An earlier run caught a concurrent Forma tarball move. Validate the committed dependency graph separately from that working copy. Keep the existing artifact checksum and screenshot assertions. No redundant cases or repeatable performance bottleneck warranted pruning tests. The checks do not exercise discovery inside every editor. Legacy REST compilation also reports lint errors beyond dependency resolution. Preserve those checks for separate remediation.

The clean install exposed Node 26 declarations incompatible with TypeScript 4.8 in @pokedex/core. Aligning its dev-only Node types with the web package restored all six type checks. Added that check to CI and the gate manifest. Verified Lerna lists all nine packages after enabling its pnpm workspace integration. The eleventh onboarding test uses a temporary workspace to check invalid scopes and scripts after a Mermaid block (11 tests in 470 ms). Initial web coverage measured 62.33% lines and 88.38% branches. The web report does not measure scripts/ or agent instructions, which have dedicated checks.
