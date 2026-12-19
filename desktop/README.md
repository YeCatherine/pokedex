# Pokédex desktop (Tauri)

The web app in a native window, with **Ask** answered by the Rust search
engine (`services/search-rs`) running inside the app over a catalogue compiled
into the binary. Asking needs no server and no network; browsing the
PokeAPI catalogue still needs the internet, as on the web.

| | Web | Desktop |
|---|---|---|
| UI | `packages/pokedex` | the same build, served from the app (`PUBLIC_BASE=/`, `REACT_APP_DESKTOP=1`) |
| Ask | GraphQL → pokedex-api → search service | Tauri command `search` → same Rust engine, in-process |
| Offline | service worker | files inside the binary; no service worker |

```bash
yarn install                     # once, at the repo root (the web build)
npm ci
npm run build                    # web build + release .app (src-tauri/target/release/bundle/macos)
(cd src-tauri && cargo test)     # the command, on the bundled catalogue (needs dist/ from build:web)
```

**Smoke check of the real window.** `cargo build --release --features smoke`
builds a variant that, once the page has loaded, opens Ask, asks "a ghost that
strikes from the shadows", prints what the page shows and exits 0 when matches
appear (non-zero otherwise, or after 60 s without a report). Run
`src-tauri/target/release/pokedex-desktop`. The feature is never in the release
bundle.

Measured on this machine (macOS, arm64): the release `.app` is 11.6 MiB; the
smoke check passed 3 runs of 3 (shadewisp, owlumen, as on the web) and failed
(exit 2) with a search command that rejects every question.

**Security.** The window may call only the app's own commands
(`capabilities/default.json`: `core:default` plus `search`). The content
security policy allows the app's own files, PokeAPI over HTTPS and pictures
from raw.githubusercontent.com, nothing else.

**Not done.** No local LLM re-ranking on desktop: the decision model that
decides when to call a model lives in the Python service. No signed or
notarised build (needs an Apple developer account). Windows and Linux builds
are not tried. No screenshot of the window (capturing another app's window
needs a screen-recording permission this session does not have).
