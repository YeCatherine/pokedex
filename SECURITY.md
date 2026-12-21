# Security policy

## Supported versions

The project has no versioned releases yet. Security fixes go to the `main`
branch (and the GitHub Pages build deployed from it) only. Older commits,
forks and local builds are not patched.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability):
open the repository's **Security** tab and choose **Report a vulnerability**.
Do not open a public issue, pull request or discussion for a security problem,
and do not send reports by email.

Include what is affected (component and commit), how to reproduce it, and
the impact you see. This is a personal project maintained on a best-effort
basis: expect an acknowledgement within a few days, and a fix or a decision
once the report is reproduced. Reporters are credited in the advisory unless
they ask not to be.

## Scope

In scope:

- the web app (`packages/pokedex`), the API gateway (`packages/pokedex-api`)
  and the shared core (`packages/pokedex-core`);
- the search service (`services/search`), its Rust port (`services/search-rs`)
  and the drops service (`services/drops-rs`);
- the Expo app (`mobile/`) and the Tauri desktop shell (`desktop/`);
- the Docker images and the compose stack in `deploy/`.

Out of scope: the public PokeAPI and other upstream services, third-party
model servers (Ollama, llama.cpp, vLLM) and their models, findings that need
a compromised machine or developer account, denial of service by volume
against a local development stack, and the GitHub Pages hosting itself.

## Secrets

- Real `.env` files are ignored by git; only `deploy/.env.example` is
  tracked, with empty or local-only values. Never commit tokens, keys or
  local paths.
- `OPS_TOKEN` protects `GET /ops/summary`. When it is set, the API asks for
  `Authorization: Bearer <OPS_TOKEN>`; nginx does not add the header, so
  build the web app without the Ops page (`WEB_OPS=0`) when the token is on.
  Rotate it by editing `deploy/.env` and recreating the API, as
  `docs/runbook.md` (Rotating configuration) describes.
- `VLLM_API_KEY` and the Android `GOOGLE_MAPS_ANDROID_API_KEY` are read from
  the environment, never from source. `DROPS_SEED` is a secret too: with it,
  spawns can be predicted.

## Local models

- Model calls default to offline behaviour: the hashing embedder and the
  facts writer need no model. Local model servers (Ollama, llama.cpp, vLLM)
  are used only when configured, and the compose `local-llm` profile is
  opt-in.
- The in-browser model (Transformers.js) is opt-in in the web app; its
  weights are downloaded only when the user turns it on.
- Model output is treated as untrusted text: answers are checked for
  grounding against the catalogue and fall back to facts when they are not
  grounded, and agent mode runs a bounded tool loop with a time limit.

## Uploads

Bring-your-own catalogues are untrusted input:

- CSV or JSON only, at most 1,000,000 bytes, 5,000 rows, 40 columns and
  2,000 characters per cell; larger files get 413, malformed ones 422.
- Catalogues are held in memory only, per client namespace: at most 4 per
  client and 16 per process, least recently used dropped first. They are not
  written to disk.
- The API applies rate limits per client; behind a proxy, set
  `TRUST_PROXY_HOPS` so limits use the real client address.

## Dependency updates

Dependencies are pinned to exact versions and installed from lockfiles
(`pnpm-lock.yaml`, `mobile/package-lock.json`, `services/search/uv.lock`,
`Cargo.lock`). `renovate.json` holds an update policy for when the Renovate
app is installed; until then, updates are made by hand, one area per commit,
with the full test suites as the regression check. There is no automatic
dependency bot.
