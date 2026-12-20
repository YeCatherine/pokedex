# REST build repair

At e1a9d64 the root build fails during CRA linting in packages/pokedex-rest. Keep the pnpm workspace and the existing rules. Check list, detail, move, table and fallback paths. Verify focused ESLint, type checking, Jest and production compilation, then run the seven recorded gates on the isolated commit. Preserve web coverage and desktop and phone comparisons. Do not include parallel Forma edits.

## Results and test changes

The original Jest run via pnpm could not resolve @/ in three of four suites (2.452 s). Match the webpack alias in Jest, supply local API fixtures and wait for observable rendered results. Existing layout and sidebar assertions remain. The homepage fixture now includes a Test entry so the original assertion also verifies navigation. Added sort, search recovery, captured list, sprite fallback, suggestion exclusions, detail and move cases. Replaced the index-based keys and nested action buttons that made list changes unstable. The captured route now renders the saved cards in its main panel. No snapshot changes.

pnpm run verify:rest passed lint and seven tests in four suites (Jest 2.399 s, 43.43% lines). The suite does not cover live upstream availability or every service-worker branch. No test pruning was warranted. The root test gate and CI now exercise the REST example. pnpm check:scripts passed 11 tests including the new directory checks. Use pnpm --dir mobile for mobile scripts while retaining its separate install boundary.
