# Compare: local chunk or federated remote

The Compare page (`/compare`) is one feature with two ways to ship it. The
host app and the feature meet only at a versioned contract, so the same
feature code runs in either mode without changes.

| | Local (default) | Remote |
|---|---|---|
| Build | `pnpm build` (the app) | `pnpm build:remote` (the feature) + the app built with `VITE_COMPARE_REMOTE_URL` |
| Where the code lives | `assets/compare-<hash>.js` and `.css` in the app build | a separately served Module Federation remote (`remoteEntry.js`, `mf-manifest.json`, `assets/`) |
| Loaded | on first visit to `/compare` | on first visit to `/compare`, from the remote's origin |
| Federation runtime | none | `@module-federation/runtime` in the host (runtime only, no host build plugin) |

## The contract

`packages/pokedex/src/contracts/compare.ts`, version `COMPARE_CONTRACT_VERSION` (semver):

- The feature module exports the component (default export) and the
  `COMPARE_CONTRACT_VERSION` it implements. The remote exposes it as
  `pokedexCompare/Compare` (`src/features/compare/remote.ts`).
- Props in, changes out: `names`, `options`, `load(name, signal)`,
  `onChange(names)`, `renderCreatureLink(name, children)`. The host owns the
  selection (the URL), the catalog and the data; the feature owns its
  rendering and its styles (`compare.css`, shipped with it). The host
  provides the Forma tokens and kit classes the feature builds on.
- A new optional prop is a minor bump. Renaming, removing or changing the
  meaning of anything is a major bump. The host mounts only a module whose
  major version equals its own.
- React, ReactDOM and the JSX runtime are shared singletons: the host
  provides its own, so the remote renders inside the host's tree (router,
  context) and never downloads its own React.

## Failure behaviour (remote mode)

`src/features/compare/compareModule.ts` and `src/features/compare/useCompareModule.ts`:

- Each attempt has a time limit (`VITE_COMPARE_REMOTE_TIMEOUT_MS`,
  default 8000 ms).
- A failed or timed-out attempt is retried once, automatically, after one
  second. After that the page says what happened (not available, too slow,
  or needs an update) and offers Try again. A module with another major
  version is not retried automatically.
- A retry fetches the remote entry under a new URL (`?attempt=<n>`):
  browsers keep a failed ES module fetch for the page's lifetime, so the
  same URL would fail again without a request.
- Only the Compare page is affected. The catalog, details, collection and
  navigation keep working, and the selection stays in the URL.
- Known limit: if the entry loads but one of the remote's chunks fails, a
  retry reuses that chunk's URL and fails again until the page is reloaded.

## Run it locally

```sh
pnpm --filter @monorepo/pokemon-app run e2e:remote   # builds the remote and a host pointed at it, runs the Compare specs against the remote plus outage, timeout and retry specs
```

`e2e/fixtures/remote-server.js` serves the remote with CORS and
`Timing-Allow-Origin`, and can be switched down, slow or failing during a test.

## Measuring the two modes

`bench/compare.bench.cjs` measures both builds in one session, interleaved,
and `bench/compare-diff.cjs` reports the difference and whether it exceeds
the run-to-run spread. See the header of each script for usage.
