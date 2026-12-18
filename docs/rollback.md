# Rollback (Pokédex)

The app is a static site on GitHub Pages, deployed only by hand with
`.github/workflows/pages.yml` (Actions → "Deploy to GitHub Pages" → Run workflow).
The workflow builds the commit given as `ref` (default `main`), runs lint and
unit tests, builds `packages/pokedex/build` and publishes it as the Pages site.
The repository's Pages source must be set to "GitHub Actions".

## Roll back a release

1. Find the last good commit on `main`: `git log --oneline`.
2. Run "Deploy to GitHub Pages" with `ref` set to that commit. Nothing is pushed
   or reverted in git; `main` keeps the bad commit until a fix lands.
   Deploying needs rights to run workflows; do it only as the release owner.
3. Open the site once. The service worker of the good build installs and waits;
   installed users get the "A new version of the Pokédex is ready" prompt and
   move to it on Reload. Their saved collection is kept (it lives in
   localStorage, not in a cache).

## If the broken release breaks the update prompt itself

The service worker checks for updates on every navigation. If the prompt does
not appear, a release that unregisters the worker
(`serviceWorkerRegistration.unregister()` in `src/index.tsx`) can be deployed;
the next visit then loads from the network. Saved captures stay in localStorage.

## Compare remote

If the federated Compare remote is bad, deploy the previous remote build to its
origin, or build the host without `REACT_APP_COMPARE_REMOTE_URL`, which ships
the local Compare chunk instead. A broken remote only affects the Compare page.

## API adapter

`pokedex-api` is stateless: roll back by redeploying the previous build. The
app falls back to REST when built without `REACT_APP_GRAPHQL_URL`.
