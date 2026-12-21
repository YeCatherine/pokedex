# ADR 0006: The Forma design system ships as a vendored, checksummed tarball

Status: accepted, 2026-12-15 (0.1.1; one 0.2.0 release for web and native since 2026-12-20)

## Context

The web app and the Expo app should look like one product: same tokens,
same components where the platform allows. Forma is developed in its own
repository and is not on a public registry. Builds and CI must work offline
and must not change when someone publishes a new version.

## Options

1. Local styles in each app (Bootstrap was the starting point).
2. A git dependency or a private registry.
3. A packed release committed under `vendor/`, with a SHA-256 file, consumed
   with `file:` by both apps.

## Decision

Option 3. `vendor/forma-ui-0.2.0.tgz` is the one release for web and React
Native. The web app loads only the PokéDex brand tokens
(`tokens.pokedex.css`). An e2e spec pins the artifact version.

## Trade-offs

- Gains: no network or credentials needed to install; an upgrade is an
  explicit, reviewable file change; web and native cannot drift onto
  different releases. Removing Bootstrap cut shipped CSS from 197 kB.
- Costs: the binary is in Git history for each release; fixes in Forma need
  a new tarball and a lockfile update in two places (root workspace and
  `mobile/`, which has its own lockfile).

## Consequences

Upgrade by replacing the tarball and its `.sha256`, updating both
`package.json` references, reinstalling with the frozen lockfile and
re-running the visual snapshots.

## Implemented in

- `vendor/forma-ui-0.2.0.tgz`, `vendor/forma-ui-0.2.0.tgz.sha256`
- `packages/pokedex/package.json` and `mobile/package.json` (`"@forma/ui": "file:…/vendor/forma-ui-0.2.0.tgz"`)
- `packages/pokedex/e2e/specs/forma-theme.spec.ts` (pins the release)
- Earlier record: [docs/architecture/decisions.md](../architecture/decisions.md) item 4
