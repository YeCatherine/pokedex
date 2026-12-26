# Pokédex desktop (Tauri)

The web app in a native window, with **Ask** answered by the Rust search
engine (`services/search-rs`) running inside the app over a catalogue compiled
into the binary. Asking needs no server and no network; browsing the
PokeAPI catalogue still needs the internet, as on the web.

| | Web | Desktop |
|---|---|---|
| UI | `packages/pokedex` | the same build, served from the app (`PUBLIC_BASE=/`, `VITE_DESKTOP=1`) |
| Ask | GraphQL → pokedex-api → search service | Tauri command `search` → same Rust engine, in-process |
| When to call a model | decision model in the Python service | the same model, ported to Rust, on weights compiled into the binary |
| Re-ranking | the configured provider (`SEARCH_RERANKER`) | a model on this machine, if one answers in time |
| Offline | service worker | files inside the binary; no service worker |

```bash
pnpm install                     # once, at the repo root (the web build)
npm ci
npm run build                    # web build + release .app (src-tauri/target/release/bundle/macos)
(cd src-tauri && cargo test)     # the command, on the bundled catalogue (needs dist/ from build:web)
```

## Re-ranking with a local model

The decision model (`services/search-rs/src/decision.rs`, running the weights
Python trains, `services/search/data/decision-model.json`) decides, offline,
whether a question is worth a model call. It makes Python's call on all 142
eval questions (`services/search-rs/tests/decision_parity.rs`). Only describe questions ("an
attack that leaves the target burned") are; names, filters and evolution
questions never are.

For those, the app sends the best 8 matches to an OpenAI-compatible model on
this machine with the request the Python gateway sends (`rerank_parity.rs` there
checks it on the 14 eval questions that are routed), and shows the model's
order with "ranked first by qwen3:1.7b" on the first match. When no model
answers, the order is the retrieval one and the first match says why:

| What happened | Note on the first match |
|---|---|
| Nothing listening, connection dropped, error status (model not pulled) | retrieval order: no local model answered |
| No complete answer within the deadline | retrieval order: the local model took too long |
| An answer that is not the ranking JSON | retrieval order: the local model's answer was unusable |
| `POKEDEX_RERANKER=off` or a setting the app refuses | retrieval order: local re-ranking is off |

```bash
ollama pull qwen3:1.7b                                 # once; the default model
POKEDEX_RERANKER=llamacpp:<model> npm run dev          # or vllm:<model>; off turns it off
OLLAMA_URL=http://127.0.0.1:11434/v1                   # LLAMACPP_URL, VLLM_URL as in the Python gateway
POKEDEX_RERANK_TIMEOUT_MS=8000                         # one deadline for connect, send and the whole answer
(cd src-tauri && cargo test --test local_rerank -- --ignored --nocapture)   # the real model
```

Nothing leaves the machine: only `http://` URLs on 127.0.0.1, localhost or
[::1] are accepted, the client has no TLS, ignores proxy variables and
follows no redirects. The search command is async, so the window stays
responsive while a model thinks. The fallbacks are tested against a mock
server on 127.0.0.1 (`src-tauri/tests/local_rerank.rs`), each within the deadline.
Measured here with Ollama 0.33.3 and `qwen3:1.7b` on "an attack that leaves
the target burned": 2.3 s for the first call, 0.5 s after; it put embermoth
first where retrieval had vineguard.

**Smoke check of the real window.** `cargo build --release --features smoke`
builds a variant that, once the page has loaded, opens Ask, asks "a ghost that
strikes from the shadows", prints what the page shows and exits 0 when matches
appear (non-zero otherwise, or after 60 s without a report). Run
`src-tauri/target/release/pokedex-desktop`. The feature is never in the release
bundle.

Measured on this machine (macOS, arm64): the release `.app` is 17.9 MiB
(11.6 MiB when first measured; `dist/` now holds onnxruntime's 27 MiB
WebAssembly file for in-browser search, and the decision model's weights add
0.3 MiB). The smoke
check passed 3 runs of 3 (shadewisp, owlumen, as on the web), each with
"ranked first by qwen3:1.7b" on shadewisp while Ollama ran; with
`OLLAMA_URL` on a closed port and with `POKEDEX_RERANKER=off` it passed with
the matching note instead. It failed (exit 2) with a search command that
rejects every question.

**Security.** The window may call only the app's own commands
(`capabilities/default.json`: `core:default` plus `search`). The content
security policy allows the app's own files, PokeAPI over HTTPS and pictures
from raw.githubusercontent.com, nothing else. The local model is called from
Rust, not from the page, so the policy needs no localhost entry.

**Works offline.** Ask, the decision model and, with a local model running,
re-ranking. **Not done.** No signed or notarised build (needs an Apple
developer account). Windows and Linux builds are not tried. The hosted
re-ranker (Claude) and written answers stay in the Python service. The Ask
page shows the re-rank only through the reasons on the first match; it has
no control of its own to turn it on or off. No screenshot of the window
(capturing another app's window needs a screen-recording permission this
session does not have).
