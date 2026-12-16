# Rollback (Pokédex)

The app is a static site on GitHub Pages (`gh-pages` branch, built by
`.github/workflows/builder.yml` or `yarn workspace @monorepo/pokemon-app deploy`).

## Roll back a release

1. Find the last good commit on the release branch: `git log --oneline`.
2. Build and deploy it from a clean checkout:
   ```bash
   git switch --detach <good-commit>
   yarn install --frozen-lockfile
   yarn workspace @monorepo/pokemon-app build
   yarn workspace @monorepo/pokemon-app deploy
   ```
   Deploying needs push rights to the repository; do it only as the release owner.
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
