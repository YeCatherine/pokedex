# Build comparison: legacy, modular and federated (P18)

Three ways to ship the Pokédex web app, measured on the same machine with
the same fixture data (30 synthetic creatures, no network), Chromium 125
headless, 1440×900, no throttling, cold cache per run. Lab numbers only:
they say nothing about field performance.

| | Legacy | Modular | Federated |
|---|---|---|---|
| What it is | Create React App on Node 16, one bundle | Vite on Node 24, Compare as a lazy chunk of the app | Vite host + Compare built and deployed as a Module Federation remote |
| Deployables | 1 static site | 1 static site | 2 (host site + remote origin) |
| Production build, wall time | 9 s | 3.2–3.8 s (3 runs) | 6.0–6.2 s (host + remote, 3 runs) |
| Main JS (raw) | 222,744 B | 210,114 B (P06) | same as modular on every page but Compare |
| Compare deep link: JS loaded | n/a (no Compare) | 227,277 B | 404,693 B (+78 %) |
| Compare feature JS | n/a | 5,011 B | 182,158 B (runtime ×2 + remoteEntry + feature) |
| Compare deep link: table ready (median, 7 interleaved runs) | n/a | 67.2 ms | 85.8 ms (higher, spreads do not overlap) |
| FCP / LCP on Compare | n/a | 47.9 ms | 43.8 ms (within noise) |
| Explore list ready / LCP / CLS (5 runs) | 134 ms / 138.5 ms / 0.102 | LCP 89 ms, CLS 0 after P10 | same as modular |
| Failure modes | none beyond the app | none beyond the app | remote down, slow, 5xx, incompatible, broken render: all handled and tested (`e2e:remote`, 22 cases) |
| Extra dependencies | – | – | @module-federation/runtime (host), @module-federation/vite (remote); lockfile +82 lines |
| Offline (PWA) | not precached | precached with the app | remote is cross-origin, not precached: Compare is unavailable offline |

Sources: legacy from `evidence/pokedex/P03` and the Node 16 matrix in
`P06`; modular and federated from the interleaved bench in `P13/bench`
(`pnpm bench:compare` with both targets, then `pnpm bench:compare:diff`),
build times measured with `pnpm e2e:build:current` and
`pnpm build:remote && pnpm e2e:remote:build`. The legacy row was measured
with the same harness settings on the same machine but on an earlier day,
and cannot run the Compare benchmark because it has no Compare page.

## Costs

- **Legacy**: unmaintained toolchain (CRA, Node 16 end of life), slowest
  build, layout shift at the edge of the 0.1 budget. No independent release.
- **Modular**: one build, one deploy, smallest JS, Compare works offline and
  is code-split, so it costs nothing until opened. Compare is released with
  the app.
- **Federated**: Compare can be released on its own, behind the versioned
  contract (`src/contracts/compare.ts`). It costs 177 kB more JS on the
  Compare route (mostly two copies of the federation runtime), about 19 ms
  more before the table is ready, a second origin to host and monitor,
  failure handling that must stay tested, and no offline Compare.

## Recommendation

Ship the **modular** build. The Pokédex has one team and one release
cadence, so the federated remote buys independence nobody needs yet, at a
measurable cost in bytes, latency, offline support and operations. Keep the
federated build and its tests (`pnpm e2e:remote`) as the proven path for
the day Compare gets its own owner or release schedule; the contract and
failure handling already exist. Retire the legacy CRA build.
