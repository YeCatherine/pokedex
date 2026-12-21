# Pokédex: AI search on web, phone and desktop

A catalogue product built the way a forward-deployed engineer would ship one
to a customer: a web app, a phone app and a desktop app on one domain
package; one API gateway; a search service that answers questions with
grounded, streamed answers from **local** models; an agent mode; a page to
bring your own catalogue; an Ops page; traces across every service; and the
numbers to back each claim. Everything runs offline on fixture data.

![Product tour: Explore, Ask, Describe it, Detail, Compare, Drops nearby, Collection, light theme](docs/demo/pokedex-tour.gif)

## In two minutes

**The problem.** A catalogue app people keep on their phone must stay
usable on a bad network, keep what they collected through every release
(and a rollback), stay polite to the free public API it reads, and answer
plain-language questions ("a fast water creature", "compare the two
fastest water types") without inventing facts, without a paid model, and
with an operator who can see when the AI is slow, wrong or replaced.

**What was deployed** (locally and as a Docker Compose stack; see
[Known limitations](#known-limitations)):

- **Clients:** a React + TypeScript PWA (`packages/pokedex`), an Expo React
  Native app (`mobile/`) and a Tauri desktop app (`desktop/`), sharing
  rules, typed GraphQL queries and stream reducers through `@pokedex/core`
  and one Forma design-system release.
- **One gateway:** `packages/pokedex-api` (NestJS): GraphQL for reads, REST
  for streams, health and Ops; caching, upstream budgets, `traceparent` to
  every service.
- **Search** (`services/search`, Python, FastAPI): question → typed filter,
  BM25 + vectors fused with RRF, a decision model that routes only
  descriptive questions to an LLM, answers that must pass a grounding check
  or are replaced by a facts answer, streamed as server-sent events.
- **Model gateway:** one string picks the provider: Ollama, llama.cpp,
  vLLM, Transformers.js (all OpenAI-compatible) or a hosted model (wired,
  never called).
- **Agent mode:** a bounded tool loop (6 calls, 20 s, 4 000 tokens) over
  four read-only catalogue tools, behind a guard.
- **Your data:** upload a CSV or JSON catalogue, check the inferred column
  mapping, then search and ask it with the same pipeline.
- **Rust:** `services/search-rs`, a port with the same top 10 on all 142
  eval questions (runs in-process in the desktop app), and
  `services/drops-rs`, location drops with server-side catch rules.
- **Ops:** a page with latency per stage, fallback and grounded rates,
  errors, tokens and cost per request; OpenTelemetry traces from web to
  model.

**Measured results** (this repo, this Mac; details and dates below):

| Area                     | Result                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Retrieval, 142 questions | recall@5 0.968 / MRR 0.970 with no model; 0.983 / 0.987 with `nomic-embed-text` + local re-ranker; gate 0.95                              |
| Grounded answers         | facts writer 142/142; local `qwen3:1.7b` 133/142 kept, 9 replaced by the facts answer; Describe 45/45                                     |
| Streaming latency        | matches on screen 36–122 ms, first draft words 103–233 ms, checked answer 282–453 ms (local model, warm, 3 runs)                          |
| Agent mode, 30 tasks     | rules planner 30/30 (p50 1 ms); model planner 24/30 (p50 1.2 s); 8/8 unsafe or off-topic refusals correct                                 |
| Your data, 34 questions  | recall@5 1.000, MRR 0.985 on a 60-row outdoor-gear shop; 34/34 facts answers grounded                                                     |
| Python vs Rust           | same top 10 on 142/142; in-process p50 0.52 → 0.031 ms; 1 360 → 24 315 req/s; 183 → 11 MB                                                 |
| Drops service            | 25 800 req/s, p99 4 ms on `GET /drops` (one process)                                                                                      |
| Lighthouse (3 pages × 3) | accessibility 1.0, best practices 1.0, CLS ≤ 0.063, script 255–264 KB, performance 0.88–0.89                                              |
| Accessibility            | axe WCAG 2.0/2.1/2.2 A and AA: 8 pages × 2 themes × desktop/mobile offline, plus Ask, Describe, Nearby, Ops and Your data through the API |
| Unit and service tests   | web 315, core 77, API 195, mobile 41, Python 174, Rust 16 (search-rs 7, drops-rs 9)                                                       |
| Browser tests            | 222 Playwright tests in the offline suite, plus adapter, matrix (24), nearby (12), visual (14) and Compare remote (24) suites             |
| Native app               | Maestro flows 3/3 on the iOS simulator and 3/3 on the Android emulator                                                                    |

**Limitations, in one breath:** native verified on simulator and emulator
only; no hosted LLM was ever called; no GPU runs; Docker images were not
built here (no daemon); uploaded catalogues live in one process's memory.
The full list is in [Known limitations](#known-limitations).

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    W["Web app / PWA<br/>packages/pokedex<br/>Explore, Smart search, Detail,<br/>Compare, Nearby, Your data, Ops"]
    M["Expo app<br/>mobile/<br/>Find, Ask, Describe, Agent,<br/>Nearby, Collection"]
    D["Desktop app<br/>Tauri, desktop/"]
    TB["In-browser model<br/>Transformers.js, opt-in"]
    MAP[("OpenStreetMap tiles<br/>Nominatim place search")]
  end
  Core["@pokedex/core<br/>explore search, Ask filter edits,<br/>stream reducers, typed GraphQL"]
  API["pokedex-api, NestJS<br/>GraphQL + REST gateway<br/>cache, read budgets, SSE relay,<br/>/health/ready, /ops/summary"]
  PA[("PokeAPI")]
  subgraph Search["services/search, Python FastAPI"]
    PY["parser, filters, BM25 + vectors, RRF<br/>visual index, grounding check"]
    DM["decision model<br/>when to call an LLM"]
    AG["agent mode<br/>guard, planner, 4 tools,<br/>bounded loop"]
    OC["own catalogue<br/>upload, column mapping,<br/>same retrieval and check"]
    MET["metrics window<br/>/metrics/summary"]
    GW["model gateway<br/>OpenAI-compatible client,<br/>hosted adapter, prices"]
  end
  LM[("Local models<br/>Ollama qwen3:1.7b, embedders<br/>llama.cpp, vLLM, Transformers.js")]
  HM[("Hosted model<br/>wired, never called")]
  RS["search-rs, Rust axum<br/>same top 10, parity-tested"]
  DR["drops-rs, Rust axum<br/>H3 cells, deterministic spawns,<br/>server-side catch rules"]
  DB[("SQLite<br/>catches only")]
  OT[["OpenTelemetry traces<br/>web, API, search, drops"]]
  W --> Core
  M --> Core
  W -. opt-in .-> TB
  W -. Nearby map .-> MAP
  M -. Nearby map .-> MAP
  W -->|GraphQL, SSE| API
  M -->|GraphQL, SSE| API
  API -->|budgeted reads| PA
  API -->|search, describe, streams| PY
  API -->|agent stream| AG
  API -->|catalogue upload, ask| OC
  API -->|ops summary| MET
  PY --> DM
  DM -->|descriptive questions only| GW
  PY -->|answer writer| GW
  AG -->|model planner, opt-in| GW
  OC --> GW
  GW --> LM
  GW -.-> HM
  API -->|dropsNearby, catchDrop| DR
  DR --> DB
  D -->|in-process, offline| RS
  API -.-> OT
  PY -.-> OT
  DR -.-> OT
  RS -.-> OT
```

Why it is built this way: [architecture decision records](docs/adr/README.md)
(Python reference with a Rust parity port, SSE through the gateway, the
grounding check, local models via one OpenAI-compatible gateway, decision
routing, the vendored design system, one gateway, offline fixtures, the
own-catalogue mapping, the bounded agent loop).

## Run it

Needs Node 24.14.1 (`.nvmrc`), [uv](https://docs.astral.sh/uv/) and a Rust
toolchain; Ollama with `qwen3:1.7b` is optional.

```bash
nvm use && corepack enable pnpm
pnpm install --frozen-lockfile
pnpm dev:offline     # every service + the web app on 30 invented creatures; opens the app and Ops
```

`pnpm dev` does the same on real PokeAPI data; `pnpm start` serves the
production build. A terminal panel (React for the command line,
[Ink](https://github.com/vadimdemedes/ink)) shows each service with its
state and URL while it starts. Once every row is ✔ the browser opens the
app and the Ops dashboard; keys `a` app, `o` Ops dashboard, `g` GraphQL,
`l` logs, `q` quit. Service output goes to `.stack/logs/`; `--plain`
prints lines instead (CI, pipes). When Ollama has `qwen3:1.7b` the answers
are written by that local model, otherwise from catalogue facts.

| URL                               | What                                                |
| --------------------------------- | --------------------------------------------------- |
| http://localhost:5201/pokedex/    | the app (`pnpm start`: port 5200)                   |
| http://localhost:5201/pokedex/ops | Ops dashboard: latency, fallbacks, cost per request |
| http://127.0.0.1:5204/graphql     | GraphQL gateway                                     |

## Where to read next

| You want                                      | Read                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Run the stack on one host and operate it      | [docs/runbook.md](docs/runbook.md) (Docker Compose: health, logs, traces, rollback, scaling, failures) |
| Search a customer's own catalogue             | [docs/custom-catalogue.md](docs/custom-catalogue.md)                                                   |
| Read and rerun the evals, every provider      | [services/search/evals/README.md](services/search/evals/README.md)                                     |
| Why each architecture decision was taken      | [docs/adr/README.md](docs/adr/README.md)                                                               |
| How search, the model gateway and agents work | [services/search/README.md](services/search/README.md)                                                 |
| The gateway's limits, health and errors       | [packages/pokedex-api/README.md](packages/pokedex-api/README.md)                                       |
| Release and rollback of the web app           | [docs/rollback.md](docs/rollback.md)                                                                   |
| Which package is canonical and why            | [docs/architecture/packages-audit.md](docs/architecture/packages-audit.md)                             |
| Working in this repo (people and AI agents)   | [AGENTS.md](AGENTS.md), [pnpm setup and rollback](docs/pnpm.md)                                        |

## Verify it in 20 minutes

Each line checks one claim above, offline, without a model:

```bash
pnpm --filter @pokedex/core run test                               # 77 tests: explore search, Ask edits, stream reducers
pnpm --filter @monorepo/pokedex-api exec jest --ci                 # 195 tests: gateway, limits, relays, Ops
pnpm --filter @monorepo/pokemon-app exec vitest run src            # web unit tests
(cd services/search && uv run pytest -q)                           # 174 tests: retrieval, grounding, agent, catalogues, metrics
(cd services/search && uv run python -m pokedex_search.evals)      # retrieval gate on 142 questions
(cd services/search && uv run python -m pokedex_search.agent.evals)  # agent gate on 30 tasks (rules planner)
(cd services/search-rs && cargo test)                              # Rust parity: same top 10 as Python on 142 questions
(cd services/drops-rs && cargo test)                               # spawn determinism and catch rules
pnpm --filter @monorepo/pokemon-app run e2e                        # build against fixtures, then the offline Playwright suite
```

With Ollama and `qwen3:1.7b`: `uv run python evals/report.py --rerank
ollama:qwen3:1.7b` in `services/search` reproduces the provider table.

## Demo

The tour is code, not a screen capture: [`e2e/demo/tour.spec.ts`](packages/pokedex/e2e/demo/tour.spec.ts)
drives the real local stack, and each step's expectations must pass before
it is recorded. Re-record after any change:

```bash
pnpm --filter @monorepo/pokemon-app run demo:record   # needs uv, cargo and ffmpeg; writes docs/demo/
```

[MP4 version (0.4 MiB)](docs/demo/pokedex-tour.mp4) · stills in [docs/demo](docs/demo)

| Ask: smart search                                                                                                                                        | Describe it: search by looks                                                                                                | Drops nearby (Rust service)                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/02-ask.png" width="300" alt="Ask page: lightning mouse-like creature understood as type spark, a grounded answer and three matches"> | <img src="docs/demo/03-describe.png" width="300" alt="Describe it page with on-device matches and the optional model card"> | <img src="docs/demo/06-nearby.png" width="300" alt="Drops nearby: creatures within walking distance with direction and time left"> |

| Phone web                                                                    | Phone web                                                            | iOS app (simulator)                                                                                          | Android app (emulator)                                                                                                  |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/phone-explore.png" width="180" alt="Explore on a phone"> | <img src="docs/demo/phone-ask.png" width="180" alt="Ask on a phone"> | <img src="docs/demo/native-ios-list.png" width="180" alt="Expo app on the iOS simulator: list with sprites"> | <img src="docs/demo/native-android-detail.png" width="180" alt="Expo app on the Android emulator: detail with artwork"> |

Native screenshots come from the Maestro flows on the iOS simulator and the
Android emulator, not from physical devices.

## What the product does

### Explore: smart faceted search

Explore reads a free-text query into facets ("lightning" → type electric,
"gen 1", "kanto", "golden" → colour yellow, "tiny"), looks-like hints
("mouse-like") and remaining words, shown as removable chips ("Understood
as: Type: Electric · Looks like: mouse"). Facets (type, colour, shape,
size, generation, habitat, captured) combine OR inside a facet and AND
across facets, with disjunctive counts so a person sees what ticking
another value would add. Remaining words rank by name prefix, substring and
typos first, then genus, type, colour, shape, habitat and text. Every bit of
state is in the URL, so reload and Back restore it. Desktop has a sticky
facet panel; phones a "Filters (n)" sheet. The engine is one pure call,
`exploreSearch` in `@pokedex/core`, shared by the web app and the Expo app's
Find. "Ask AI about “<query>”" in the toolbar hands the query to Smart search.

### Smart search: Ask, Describe and Agent in one place (in progress)

The web app is merging Ask, Describe it and Agent mode into one Smart search
popup, opened from the header or from Explore (`?smart=<query>`). At the
time of writing that popup was being finished and was not yet committed;
Ask, Describe it and Agent are described below as they work today. The Expo
app already has this shape: one Search screen with Find, Ask, Describe and
Agent modes (`mobile/app/search.tsx`).

### Ask: grounded answers, streamed

Ask turns a question into a typed filter ("fast water creatures" → type
water, speed at least 75) and shows it as chips you can remove. Type pills
count what each type would give with the other filters kept, and "Refine
the filter" edits type, a minimum stat, sort order and item evolutions.
Every edit lives in the URL, so a refined search survives reload and can be
shared. Above the results (each with its small picture) sits a one-sentence
answer grounded in the top hits, with links to every creature it cites. The
search service writes it from catalogue facts, or with a local model
(Ollama qwen3:1.7b) and checks it first: citations must be hits, and every
number must come from the cited facts or the question. A model answer that
fails the check is replaced by the facts answer
([ADR 0003](docs/adr/0003-grounding-check-and-facts-fallback.md)).

The answer streams ([ADR 0002](docs/adr/0002-sse-streaming-through-the-gateway.md)):
the matches appear first, then the model's draft as it writes (marked as a
draft, announced politely to screen readers), then the checked answer
replaces it. **Stop** (keyboard reachable) aborts the request through the
API to the model and keeps the matches. If the model gives up, the page says
so instead of leaving a gap.

| Streamed answer, live (local qwen3:1.7b, warm, 3 runs, this Mac) | Result     |
| ---------------------------------------------------------------- | ---------- |
| Matches on screen                                                | 36–122 ms  |
| First words of the draft                                         | 103–233 ms |
| Checked answer                                                   | 282–453 ms |

| Measure (142 eval questions, this Mac, 2026-12-19)       | Result                                           |
| -------------------------------------------------------- | ------------------------------------------------ |
| Facts answers grounded                                   | 142/142                                          |
| Local model answers grounded (rest fell back to facts)   | 133/142                                          |
| Local model latency p50 / p95                            | 676 / 1223 ms                                    |
| Browser tests (API + Python service, desktop and mobile) | adapter suite: 59 passed, 1 skipped (2026-12-20) |

Details: [services/search/evals/results/search-rag.md](services/search/evals/results/search-rag.md).
A later provider run on a much busier machine (load average 23 → 106) kept
93.7% of the model's answers (9 of 142 fell back), p50 1.6 s, p95 6.8 s:
[providers.md](services/search/evals/results/providers.md).

### Describe it: find a creature by its looks, on the device

The Describe page searches a visual index (PokeAPI colour, shape, habitat,
genus, size and types for all 1025 species, 155 KiB) with word matching
that knows synonyms ("golden" → yellow, "lightning" → electric), typos and
comparisons ("mouse-like"), and explains every result. Types are matched but
never written into the description. An optional in-browser model
(Transformers.js, all-MiniLM-L6-v2 q8, about 23 MB, in a Web Worker) adds
ranking by meaning. Nothing downloads until the user taps "Download model";
after that the model, its runtime and the embeddings are cached, so it works
offline, and "Remove model" deletes all of it. The worker is not in the
service worker's precache.

| Measure (Chromium, this Mac, WebAssembly, 2026-12-19)                                                          | Result                                                                      |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Fixture evals, word match (135 queries)                                                                        | recall@1 0.88, recall@5 1.00                                                |
| First install: download, load, embed 1025 descriptions                                                         | 18.5 s                                                                      |
| Reload from cache / offline reload and a query                                                                 | 0.8 s / 1.0 s                                                               |
| Query, submit to merged results (p50 / p95)                                                                    | 63 / 78 ms                                                                  |
| Real catalogue recall@5 (20 questions), words only / words + meaning                                           | 90% / 90%                                                                   |
| Real catalogue recall@5, word match, 26 questions (20 above + 6 by type, e.g. "lightning mouse-like creature") | 24/26 browser tier, 24/26 server tier (19 and 20 before types were indexed) |

Meaning does not raise recall on the real catalogue yet: its index holds
structured fields only (flavour texts are game text and are not committed).
Details: [services/search/evals/results/browser-model.md](services/search/evals/results/browser-model.md).

**Written answer (server RAG).** With the GraphQL API configured, "Get a
written answer" asks `describe` in pokedex-api, which calls the Python
service: BM25 + vector retrieval over the same descriptions, then a local
model (Ollama, OpenAI-compatible) answers in one or two sentences with JSON
whose citations are an enum of the retrieved names. The service checks the
answer again and drops it if it cites or names a species it was not shown;
the matches are always returned. Spans `describe.retrieve` and
`describe.generate` record tokens, never the question text.

| Measure (qwen3:1.7b via Ollama, 45 hand-written fixture queries) | Result       |
| ---------------------------------------------------------------- | ------------ |
| Answers that passed the grounding check                          | 100%         |
| Answer cites the expected species (first)                        | 93% (93%)    |
| Answer latency p50 / p95                                         | 428 / 581 ms |
| Mean tokens in / out                                             | 290 / 29     |

Details: [services/search/evals/results/describe-rag.md](services/search/evals/results/describe-rag.md).

### Agent mode: questions that take several lookups

`POST /agent/stream` (relayed by pokedex-api) answers questions such as
"compare the two fastest water types" with a bounded loop of four typed,
read-only tools: `search`, `get_creature`, `compare`, `evolution`. A guard
refuses unsafe and off-topic questions before any tool runs. At most 6 tool
calls, 20 s and 4 000 model tokens; the final answer passes the same
grounding check. The rules planner is the default; `AGENT_LLM=ollama:qwen3:1.7b`
lets the model pick tool calls, and the rules take over when it fails
([ADR 0010](docs/adr/0010-agent-mode-bounded-tool-loop.md)). The stream shows
the plan, each tool call and result, then the cited answer; the Expo app
renders it today; the web app's Smart search popup is in progress.

| Planner (30 tasks: 22 answers, 4 off-topic, 4 unsafe) | Passed      | p50 / p95      | Tokens (30 tasks) |
| ----------------------------------------------------- | ----------- | -------------- | ----------------- |
| rules (default)                                       | 30/30, 100% | 1.08 / 2.57 ms | 0                 |
| `qwen3:1.7b` tool calling                             | 24/30, 80%  | 1.20 / 2.73 s  | 44 979            |

Six of the model's 16 kept answers were grounded but wrong (it compared the
wrong pair): the grounding check proves where a fact came from, not that the
right question was asked. Details: [agent-rules.md](services/search/evals/results/agent-rules.md),
[agent-model.md](services/search/evals/results/agent-model.md) and
[services/search/README.md](services/search/README.md#agent-mode).

### Your data: bring your own catalogue

The **Your data** page (web builds with the API) uploads a CSV or JSON file
(or **Try the sample shop**), shows the inferred column roles (id, name,
searchable text, numbers, categories) and the problem rows, lets the person
correct the mapping, then searches and asks it with the same parser, hybrid
retrieval, streaming and grounding check
([ADR 0009](docs/adr/0009-own-catalogue-column-mapping.md)). On a 34-question
eval over a 60-row outdoor-gear shop: recall@5 1.000, MRR 0.985 (gate 0.90),
facts answers 34/34 grounded, local model 32/34 kept. Limits: 1 MB,
5 000 rows, 4 catalogues per client and 16 per process, in one process's
memory; each client reads only its own
([ADR 0011](docs/adr/0011-catalogues-per-client.md)). Full write-up:
[docs/custom-catalogue.md](docs/custom-catalogue.md).

### Drops nearby (Rust service) with an OpenStreetMap map

Creatures from the catalogue drop in H3 map cells for 15 minutes; the Nearby
page lists them nearest first with distance and direction in words, and a
Catch button within 40 m. Spawns are a keyed hash of (seed, cell, window),
so nothing but catches is stored
([ADR](docs/architecture/adr-drops-deterministic-spawns.md)); the server
checks range, time, travel speed and duplicates; the player's coordinates
are never stored or logged. Web flow: browser → pokedex-api (`dropsNearby`,
`catchDrop`) → [services/drops-rs](services/drops-rs/README.md). Measured:
25 800 req/s, p99 4 ms on `GET /drops` (one process, this laptop,
2026-12-18). Enable with `REACT_APP_DROPS=1` in the app and
`DROPS_SERVICE_URL` in the API.

The page opens at a default place (Amsterdam Centraal,
`REACT_APP_NEARBY_DEFAULT`) with no permission prompt. An OpenStreetMap map
(Leaflet, lazy chunk) shows the current point, the 40 m catch circle and one
keyboard-operable marker per drop, kept in sync with the list. Place search
is an ARIA combobox over Nominatim (debounced, at most 1 request/s, cached);
"Use my location" is opt-in, with words for every geolocation state. The
last place is kept in localStorage, rounded to 3 decimals.

The Expo app has the same list and an OSM map with place search: location
is asked for only when you press "Use my location" and only while the app is
open (expo-location, when-in-use), a typed place works the same way, and
replies are announced to screen readers. The words, device-token and
coordinate checks are shared through `@pokedex/core`.

### Ops

![The Ops page after nine questions answered by a local model](docs/demo/ops.png)

The Ops page (`/pokedex/ops`, web builds with the API) is the view to hand a
customer: is the AI answering, how fast, how often its answer was replaced by
the facts, and what it costs. It reads `GET /ops/summary` from pokedex-api,
which merges the API's own counters (requests by route and status, cache hit
rate, rate-limit rejections, upstream errors, search timeouts, latency
percentiles) with the search service's `GET /metrics/summary` (p50 and p95
per stage: retrieval, first words, writing the answer, whole request;
fallback, grounded and error rates; tokens and cost per request; models).
Both keep a bounded window in memory and store no questions or answers, only
their lengths. Values are text with units, the detail is in tables, and the
status is a word and an icon, not a colour. Auto-refresh (5 s) pauses while
the tab is hidden and starts off under reduced motion. Dark theme:
[docs/demo/ops-dark.png](docs/demo/ops-dark.png).

Measured once on this Mac (2026-12-20), the fixture app and pokedex-api in
front of services/search with `SEARCH_ANSWER_LLM=ollama:qwen3:1.7b`: 8 Ask
questions, then two on the sample shop in Your data (the script opened Ops
before the second finished, so the search window holds one). Load average
18.40 before the run and 68.40 after it (1-minute), so the latencies are
pessimistic.

| What                                                      | Value                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Search requests in the window                             | 9 (8 Ask streams, 1 Your data stream)                                              |
| Retrieval p50 / p95                                       | 1.3 / 3.9 ms                                                                       |
| First words p50 / p95                                     | 424 / 720 ms                                                                       |
| Whole request p50 / p95                                   | 1.85 / 10.54 s                                                                     |
| Answers shown as the model wrote them                     | 7 of 9                                                                             |
| Fallback to the facts answer (failed the grounding check) | 2 of 9 (22.2%)                                                                     |
| Errors                                                    | 0                                                                                  |
| Tokens                                                    | 2,488 in, 581 out (341 per request)                                                |
| Cost                                                      | $0 (local model; a hosted model is priced from `gateway/prices.py`, never guessed) |
| API requests / cache hit rate                             | 19 / 47.8% (32 of 67 upstream reads)                                               |

In the browser, six of the eight Ask questions reached "Answer ready" in 1.5
to 2.1 s; two took 7.1 and 10.9 s, which is the p95 above. Tests:
`services/search/tests/test_metrics.py`, `packages/pokedex-api/test/ops.spec.ts`,
`packages/pokedex/src/features/ops` and `e2e/adapter-specs/ops.spec.ts`
(asks questions, checks the numbers moved, axe WCAG 2.2 A/AA in both themes).

### Tracing

Every request carries a W3C `traceparent` from the gateway to search, drops
and the model calls; GraphQL search and drops answers return their
`traceId`. The search service exports OpenTelemetry spans when
`OTEL_EXPORTER_OTLP_ENDPOINT` is set (`search`, `gateway.decide`,
`describe.retrieve`, `describe.generate`, `chat <model>` with token counts,
`invoke_agent` / `execute_tool` for the agent); search-rs and drops-rs emit
their own spans (tested in `tests/spans.rs`). Spans record lengths and
tokens, never question text or coordinates. See
[docs/runbook.md](docs/runbook.md#logs-and-traces).

### Languages

The Expo app's settings menu offers 8 languages (en, de, fr, es, it, ja, ko,
zh-Hans) for the interface and creature names, and System/Light/Dark themes.
The web app offers the same 8 languages from the toolbar's language menu
(saved per device, or the browser's best match) and keeps `<html lang>` in
step. Every page is translated: the shell and navigation, Smart search (Find,
Ask, Describe and Agent), Explore with its sort options, detail and move
pages, Compare, Collection, Drops nearby, Your data and Ops; creature names
follow the language too. Compare loads as a separate module, so the host
passes it the translator (`translate`, contract 1.2.0) and it falls back to
English without one. Text the services write (model answers, match reasons,
row problems in an upload, tool errors, refusals) and the example search
queries (the query parser reads English) stay English and are marked
`lang="en"`. An ESLint rule (`packages/pokedex/eslint.config.mjs`) rejects
bare JSX text anywhere in `src/features/`, and
`packages/pokedex/e2e/nearby-specs/languages-axe.spec.ts` switches the UI to
German and Japanese and runs axe on Explore, Ops and Your data.

### Offline, upstream safety and releases

- **Offline:** a service worker answers data network-first and artwork
  cache-first; captured species live in their own cache that browsing cannot
  evict. The collection itself is in localStorage (web) or AsyncStorage
  (native) and is never overwritten by a build that cannot read it.
- **Upstream safety:** the API rejects queries that could cost more than 201
  upstream reads, charges each client the estimated cost of every query,
  caps upstream traffic for the whole server and remembers 404s briefly
  ([ADR 0007](docs/adr/0007-one-graphql-gateway.md)).
- **Releases:** deployed by hand with `.github/workflows/pages.yml`; a
  rollback is the same workflow run on the last good commit
  ([docs/rollback.md](docs/rollback.md)), rehearsed by an e2e test. The
  Compose stack has its own runbook ([docs/runbook.md](docs/runbook.md)).

### Quality numbers in detail

| Check                                                          | Result                                                                                                                        |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (2026-12-20, re-run for this README)                | core 77, API 195, mobile 41, Python 174, Rust 16: all passing. Web: 315 passing in a working tree with other work in progress |
| Browser tests (Playwright, offline fixtures, production build) | 222 tests listed in the committed offline suite (desktop and mobile Chromium); 6 adapter spec files; visual 14                |
| Browser matrix                                                 | Chromium, WebKit, Firefox × 4 widths × dark/light: 24/24, three runs (2026-12-18)                                             |
| Accessibility                                                  | axe WCAG 2.0/2.1/2.2 A and AA 8 pages × 2 themes × desktop/mobile, plus scripted keyboard, reflow and reduced-motion checks   |
| Layout stability                                               | worst CLS 0.018 across pages (mobile list was 0.21 before the fix; 2026-12-18)                                                |
| CSS shipped                                                    | main stylesheet 78–105 kB raw, about 13 kB gzipped in current builds (197 kB before Bootstrap was removed)                    |
| Native app                                                     | Maestro flows on the iOS simulator and the Android emulator (not on physical devices)                                         |
| Evals                                                          | 142 retrieval questions, 135 + 26 + 18 Describe queries, 45 Describe answers, 30 agent tasks, 34 own-catalogue questions      |

## Reference

### Toolchain

Pinned toolchain: **Node 24.14.1** (`.nvmrc`, LTS, supported until April 2028) and **pnpm 10.33.0** (`packageManager` in `package.json`). The
workspace moved from Node 16, which reached end of life in 2023 and blocks
current build tools (Vite and recent Playwright need Node 18 or newer). The
root `pnpm-lock.yaml` is the only lockfile used by the workspaces (`mobile/`
and `desktop/` keep their own npm lockfiles).

```bash
nvm install && nvm use                      # reads .nvmrc -> 24.14.1
corepack enable pnpm
pnpm install --frozen-lockfile              # never rewrites pnpm-lock.yaml
CYPRESS_INSTALL_BINARY=0 pnpm install --frozen-lockfile   # skip Cypress binary download
```

Also in the repo: TypeScript with TypeDoc (`pnpm docs`), ESLint and
Prettier, Husky hooks, a commit message template (`.gitmessage`), a PR
template, Vite, Vitest, Jest (API), Playwright, Cypress, Lighthouse CI and
GitHub Actions workflows (`ci`, `pages`, `evals`, `search`, `desktop`; all
run by hand).

### Run

```bash
pnpm dev                  # every service + web dev server, opens app and Ops dashboard
pnpm dev:offline          # the same on fixture data
pnpm start                # production web build on the same services
pnpm start:pokemon        # only the web app (Vite), no services   http://localhost:3001/pokedex/
```

The Pokédex app honours `PORT`, e.g. `PORT=5201 pnpm --filter @monorepo/pokemon-app run start`.
It is built with Vite and served under `/pokedex/`. Build-time settings keep their `REACT_APP_*` names (`REACT_APP_POKEAPI_BASE_URL`, `REACT_APP_SPRITE_BASE_URL`, `REACT_APP_LOGO_URL`, `REACT_APP_RANDOM_SEED`, `REACT_APP_GRAPHQL_URL`) and are read from the environment or `.env` files.
Every build also writes `404.html`, a copy of `index.html`. GitHub Pages (the deploy target, published by hand with `.github/workflows/pages.yml`; see [docs/rollback.md](docs/rollback.md)) has no SPA fallback and serves that page, with status 404, for any path without a file. So `/pokedex/pokemon/<name>` boots the app and renders on a first visit, before the service worker is installed. The `github-pages` Playwright project serves the build without fallback (`STATIC_HOST=gh-pages`, port `E2E_PAGES_PORT`, default 5206) and checks every route on a first load and a reload.
With `REACT_APP_GRAPHQL_URL` set (for example `http://127.0.0.1:3100/graphql`), the catalog and detail pages load through the pokedex-api GraphQL endpoint; otherwise they use the REST API. The typed queries in `src/Services/queries.ts` are compiled against the API schema by `pnpm --filter @monorepo/pokemon-app run codegen` into `packages/pokedex-core/src/gql/`, and `typecheck` fails when that output is stale.

### Monorepo (Nx)

Nx 24 runs every project in the repository, whatever its language: the pnpm
workspace (`packages/*`) is discovered from its `package.json` files, and the
Expo app, the Tauri shell and the Python and Rust services from their
`project.json`. Each keeps its own toolchain (pnpm, npm, uv, Cargo); Nx adds
the dependency graph, caching of build, lint, typecheck and test, and
`nx affected`. It runs locally only (`neverConnectToCloud`).

```mermaid
flowchart LR
  core["@pokedex/core<br/>type:lib"]
  web["@monorepo/pokemon-app<br/>type:app · web"]
  mobile["pokedex-mobile<br/>type:app · mobile"]
  desktop["pokedex-desktop<br/>type:app · desktop"]
  api["@monorepo/pokedex-api<br/>type:service · TS"]
  search["pokedex-search<br/>type:service · Python"]
  searchrs["pokedex-search-rs<br/>type:service · Rust"]
  drops["pokedex-drops-rs<br/>type:service · Rust"]
  web --> core
  mobile --> core
  desktop --> web
  desktop --> searchrs
```

The arrows are build dependencies. At run time the clients call the API over
HTTP, and the API calls search and drops. `scripts/workspace.test.mjs` reads the
graph and enforces the rules behind it: libraries depend only on libraries,
services never on apps, and apps are peers. The one exception is the desktop
shell, which embeds the web build, so mobile can never import web code.

### Build, test, check

```bash
pnpm build                # nx run-many -t build (web, API, Rust release binaries, desktop bundle)
pnpm test                 # nx run-many -t test (TypeScript, Python and Rust)
pnpm typecheck            # tsc in every TypeScript project
pnpm lint                 # ESLint, ruff, cargo fmt + clippy
pnpm affected             # lint, typecheck and test only what changed since main
pnpm graph                # the Nx project graph in the browser
pnpm check:scripts        # verifies every root script and command in this README resolves
pnpm verify:tests         # core, API, web unit and mobile tests in one go
pnpm --filter @monorepo/pokemon-app run build     # type-check, then Vite production build -> packages/pokedex/build
pnpm --filter @monorepo/pokemon-app run preview   # serve that build under /pokedex/ (PORT, default 3001)
pnpm --filter @monorepo/pokemon-app run test:unit       # Vitest + coverage
```

CI, the same checks locally: `bash scripts/ci.sh` (also `.github/workflows/ci.yml`).

### Demo in five minutes (offline, no PokeAPI, no services)

```bash
nvm use && corepack enable pnpm && pnpm install --frozen-lockfile
pnpm --filter @monorepo/pokemon-app run e2e:build:current   # production build against local fixtures
pnpm --filter @monorepo/pokemon-app run e2e:serve           # http://127.0.0.1:5207/pokedex/
```

Then: search "lynx", open Fernlynx, capture it, open Collection, and open
Compare (`/pokedex/compare?names=fernlynx,cloudseal,ripplet`). Switch the theme
in the header. Everything runs from the fixture server; no request leaves it.

### Every service with one command

```bash
pnpm --filter @monorepo/pokedex-api run build   # once
pnpm stack                 # offline fixtures, search, drops, API; Ctrl-C stops them
pnpm stack --live          # catalogue from PokeAPI instead of the fixtures
pnpm stack --llm ollama:qwen3:1.7b   # answers written by a local model (Ollama running)
pnpm stack:check           # probe a running stack; exit 1 if a service is not ready
```

Each service starts only after the one before it answers its health check;
logs go to `.stack/logs/<service>.log`. A service already running on its port
is reused, not started twice.

| Service  | Language            | Port | Health                            | Role                                                                     |
| -------- | ------------------- | ---- | --------------------------------- | ------------------------------------------------------------------------ |
| fixtures | Node                | 5203 | `/api/v2/pokemon-species?limit=1` | PokeAPI-shaped catalogue of 30 invented creatures; offline web build     |
| search   | Python (FastAPI)    | 5310 | `/health`                         | question → filter, hybrid retrieval, grounded answers, agent, catalogues |
| drops    | Rust (axum)         | 5222 | `/health`                         | spawns per map cell, server-side catch rules                             |
| api      | TypeScript (NestJS) | 5204 | `/health/ready`                   | REST + GraphQL gateway; cache, budgets, `traceparent` to every service   |

Ports can be changed with `STACK_<NAME>_PORT`. `/health/ready` on the API
reports each service behind it (see the
[API README](packages/pokedex-api/README.md#health)). For a single-host
deployment with Docker Compose, see [deploy/README.md](deploy/README.md) and
[docs/runbook.md](docs/runbook.md).

### Pokédex API adapter

`packages/pokedex-api` is a NestJS 10 adapter in front of PokeAPI. It adds timeouts, caching, response validation and rate limiting. See its [README](packages/pokedex-api/README.md).

```bash
pnpm --filter @monorepo/pokedex-api run test
pnpm --filter @monorepo/pokedex-api run build
pnpm --filter @monorepo/pokedex-api run start   # http://127.0.0.1:3100/api/v2/
```

### Desktop app (`desktop/`, Tauri)

The web build in a native window, with Ask answered by the Rust search
engine running inside the app over a catalogue compiled into the binary:
asking needs no server and no network. Release `.app` 11.6 MiB; a smoke
build that asks a question in the real window passed 3 of 3 runs. See
[desktop/README.md](desktop/README.md).

### Native app (`mobile/`, Expo)

An Expo (SDK 58, Expo Router) app for iOS and Android, kept outside the pnpm
workspace so its React Native dependencies never touch the web app's. It
reuses the web app's typed GraphQL queries and client, the collection
normaliser, the comparison model, the explore engine and the stream reducers
through `@pokedex/core` (Metro watches those folders), and the Forma native
components from `vendor/forma-ui-0.2.0.tgz`, the same release the web app
uses.

- **Search:** one screen (header search icon) with Find (on-device ranking
  with `@pokedex/core`, merged with the search service's matches), Ask (the
  streamed answer, with Stop), Describe and Agent (plan, steps and the cited
  answer). Deep links `search?mode=&q=` work also while Search is open.
- **Discover:** a virtualised list of every species with search; each row
  opens the creature and has its own Catch/Release button.
- **Details:** types, size, abilities and base stats; add to or remove from
  the comparison (a fourth is refused with a message, not dropped).
- **Collection and comparison** are kept on the device (AsyncStorage) and
  survive the app being closed. A caught creature's details are saved too,
  so the collection, its pages and the comparison open with no connection.
- **Settings** (header ⋮): language (8) and theme, persisted on the device.
- **Reduced motion:** with the system setting on, screens appear without
  sliding.
- Deep links: `pokedex://pokemon/<name>`, `pokedex://collection`,
  `pokedex://compare` (in Expo Go: `exp://<host>:<port>/--/pokemon/<name>`).

Run it against the offline fixtures (no PokeAPI):

```bash
pnpm --filter @monorepo/pokedex-api run build            # once
bash mobile/scripts/serve-fixtures.sh       # fixtures :5231, GraphQL :5232
cd mobile && npm ci && npm test             # unit tests (vitest)
EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5232/graphql \
  EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL=http://127.0.0.1:5231/sprites/pokemon \
  npx expo start --port 8092
```

Pictures: list rows show each creature's 96 px sprite, the detail page its
official artwork, from PokeAPI's sprite repository by default
(`@pokedex/core` `artworkSources`, shared with the web app). The fixtures
mirror its paths and answer clients that cannot draw SVG (React Native)
with a generated PNG. When no picture loads, a letter tile in Forma colours
takes its place. Row pictures are decorative (the name is beside them);
the detail picture is labelled "Picture of <name>" for screen readers.
`8-images.yaml` checks the detail artwork is an image, not the letter tile
(simulator/emulator only: iOS simulator 3/3, Android emulator 3/3; with
the sprite host unreachable it fails, as it should).

Expo Go on Android caches pictures by URL. After the fixture artwork changes
(`pnpm --filter @monorepo/pokemon-app run fixtures:sprites`), start Metro once
with `EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL=http://localhost:5231/sprites/pokemon`
(a new cache key), or the emulator keeps showing the old pictures.

The Android emulator reaches the host at `10.0.2.2` by default; with
`adb reverse tcp:5232 tcp:5232` and `adb reverse tcp:8092 tcp:8092` the
same `127.0.0.1` URL works.

End-to-end flows (Maestro, Expo Go; `ios/` and `android/` differ only in
the app id, the steps are shared in `mobile/maestro/steps/`):

```bash
F="maestro test -e APP_URL=exp://127.0.0.1:8092"
$F mobile/maestro/ios/4-cleanup.yaml mobile/maestro/ios/1-discover.yaml mobile/maestro/ios/2-collect.yaml
xcrun simctl terminate booted host.exp.Exponent   # end the process (Android: adb shell am force-stop host.exp.exponent)
$F mobile/maestro/ios/2b-restart.yaml
# stop serve-fixtures.sh, end the process again, then:
$F mobile/maestro/ios/3-offline.yaml
# start serve-fixtures.sh again (the app stays open), then:
$F mobile/maestro/ios/3b-reconnect.yaml
# upgrade: restart Metro with "version": "1.0.1" in app.json, end the process, then:
$F mobile/maestro/ios/5-upgrade.yaml
$F mobile/maestro/ios/4-cleanup.yaml   # and set the version back
```

Drops nearby (type a place, catch a drop, refused second catch, catch in
the collection) runs against the Rust drops service with a pinned clock.
The service remembers catches, so start it fresh for each run, and end
Expo Go first: it keeps the last bundle across Maestro's `stopApp`, so a run
could otherwise test old code.

```bash
# terminal 1: drops-rs, pinned (ripplet drops within 40 m of 52.52, 13.405)
PORT=5222 DROPS_FIXED_NOW=1800000000 DROPS_SEED=e2e DROPS_DB=:memory: cargo run --release --manifest-path services/drops-rs/Cargo.toml
# terminal 2: fixtures + API with drops (pokedex-api reads DROPS_SERVICE_URL)
PORT=5203 BUILD_DIR=build-e2e-adapter node packages/pokedex/e2e/fixtures/server.js &
POKEAPI_UPSTREAM_URL=http://127.0.0.1:5203/api/v2/ DROPS_SERVICE_URL=http://127.0.0.1:5222 PORT=5204 HOST=127.0.0.1 node packages/pokedex-api/dist/main.js
# terminal 3
cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5204/graphql npx expo start --port 8092
# then
xcrun simctl terminate booted host.exp.Exponent   # Android: adb shell am force-stop host.exp.exponent
maestro test -e APP_URL=exp://127.0.0.1:8092 mobile/maestro/ios/6-nearby.yaml
```

Results (simulator/emulator only, not physical devices): iOS simulator
(iPhone 18 Pro, iOS 27.2) 3/3 and Android emulator (Medium_Phone) 3/3, each
run on a freshly fetched bundle. With the catch not saved to the collection
the flow fails at "Release Ripplet".

The flow taps "Show drops here" with the keyboard still up, as a person
would. That first failed on iOS: the tap only closed the keyboard. The
screen now keeps taps while the keyboard is open and closes the keyboard
when it loads drops, so the list is not hidden under it. After that fix:
iOS simulator 3/3, Android emulator 3/3 (each run on a freshly started,
pinned drops service: `DROPS_FIXED_NOW=1800000000 DROPS_SEED=e2e pnpm stack`).

Ask (a question, the grounded answer and its sources, removing a part of
how it was understood, narrowing by a type, a catch from the results):

```bash
pnpm stack                                     # terminal 1
cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5204/graphql npx expo start --port 8092
xcrun simctl terminate booted host.exp.Exponent   # Android: adb shell am force-stop host.exp.exponent
maestro test -e APP_URL=exp://127.0.0.1:8092 mobile/maestro/ios/7-ask.yaml
```

Results (simulator/emulator only): iOS simulator 3/3, Android emulator 3/3.
With "Remove" made a no-op the flow fails at "12 matches".

"Upgrade" is a new JavaScript bundle (1.0.0 → 1.0.1, shown as "Version …"
under the collection) opening over the data 1.0.0 kept, in Expo Go; installing
a newer native binary over an older one was not tried.

Verified on the iOS simulator and the Android emulator only, not on physical
devices.

### Performance budgets (Lighthouse CI)

```bash
pnpm --filter @monorepo/pokemon-app run e2e:build:current
cd packages/pokedex && pnpm perf    # CHROME_PATH=<Chrome> if Chrome is not installed
```

Lighthouse runs three times on Explore, a creature page and Compare, against
the offline fixture build with mobile emulation and simulated throttling.
Budgets are in `packages/pokedex/lighthouserc.cjs`; measured on 2026-12-19.

| Budget                   | Fails at          | Measured (3 pages × 3 runs) |
| ------------------------ | ----------------- | --------------------------- |
| Accessibility score      | below 1.0         | 1.0                         |
| Best-practices score     | below 1.0         | 1.0                         |
| Cumulative layout shift  | above 0.1         | 0.000–0.063                 |
| Script transferred       | above 280 KB      | 255–264 KB                  |
| Total transferred        | above 500 KB      | 431–478 KB                  |
| Performance score        | warns below 0.85  | 0.88–0.89                   |
| Largest contentful paint | warns above 4.5 s | 3.65–3.78 s                 |

Score and LCP only warn: simulated timings moved with the load on the machine
(LCP up to 4.7 s while it was overloaded); bytes, accessibility and layout
shift did not. A build with 60 KB of extra script and a logo without alt text
failed three budgets (accessibility 0.92, script 313 KB, total 524 KB). The
service worker is blocked during these runs; with it, Lighthouse waits out its
45 s load timeout although the worker's requests finish within 0.4 s. The
`performance` job in `ci.yml` runs the same check (manual runs only).

### Offline browser tests (Pokédex)

```bash
pnpm --filter @monorepo/pokemon-app run e2e:install   # once: Playwright Chromium
pnpm --filter @monorepo/pokemon-app run e2e           # build against fixtures + run Playwright
pnpm --filter @monorepo/pokemon-app run e2e:serve     # browse the fixture build at http://127.0.0.1:5207/pokedex/
pnpm --filter @monorepo/pokemon-app run e2e:adapter   # the app through pokedex-api (GraphQL), with injected upstream faults
```

`e2e` builds the app with `REACT_APP_POKEAPI_BASE_URL`, `REACT_APP_SPRITE_BASE_URL`,
`REACT_APP_LOGO_URL` and `REACT_APP_RANDOM_SEED` pointing at a local fixture server
(`packages/pokedex/e2e/fixtures`) with original synthetic creatures and generated artwork.
Any request that leaves the fixture origin fails the test
([ADR 0008](docs/adr/0008-offline-fixtures-for-tests.md)).

`e2e:adapter` builds pokedex-api and an app build that reads the catalog and detail through its GraphQL endpoint.
The browser may reach exactly two origins: the fixture server on :5203 (app, sprites) and the adapter on :5204 (`E2E_APP_PORT` / `E2E_ADAPTER_PORT` move them, e.g. `E2E_APP_PORT=5208 E2E_ADAPTER_PORT=5209 pnpm --filter @monorepo/pokemon-app run e2e:adapter`);
the adapter uses the fixture server's `/api/v2/` as its upstream. A browser request to any other origin, or for data
on the fixture origin (bypassing the adapter), fails the test. Error states are exercised by making upstream paths
fail on purpose (`FIXTURE_FAULTS=1`, see `e2e/fixtures/server.js`).

## Known limitations

- **Simulator only.** The native app is verified on the iOS simulator and
  the Android emulator, not on physical devices; installing a newer native
  binary over an older one was not tried.
- **No hosted LLM run.** The hosted re-ranker (`anthropic:claude-opus-5-5`)
  is wired and priced but was never called (paid); every model number here
  is from local models. Deploy passes no API key, so it cannot be switched
  on from `.env`.
- **No GPU runs.** Every model ran on an Apple-silicon laptop under Ollama,
  often with a load average above 40 from other work; latency numbers are
  pessimistic and say so where measured. vLLM, llama.cpp and the
  Transformers.js server are supported by the gateway but were not running
  for the last provider report.
- **Docker not run here.** No Docker daemon was available: the Compose file
  and Dockerfiles are validated (`docker compose config`,
  `deploy/compose.test.mjs`) and each image's build commands were run
  natively, but no image was built and no container started.
- **Small local model.** `qwen3:1.7b` fails the grounding check on 6–9% of
  answers (replaced by facts answers), and as an agent planner it passes
  24/30 with 6 grounded-but-wrong answers; the rules planner stays default.
- **Your data** lives in one process's memory (restart or a second replica
  loses it), with no per-customer auth or synonyms.
- **Not finished at the time of writing:** the web Smart search popup and
  the 8-language web interface.
- Screen-reader checks (VoiceOver, NVDA, TalkBack) have not been run by a
  person.
- The Pages workflow has not run on GitHub yet; its steps were run locally.
- Builds that read from GraphQL show an offline notice instead of saved data
  (Cache Storage cannot key POST requests).
- The Ops gateway summary does not relay the agent's per-tool block yet.
- One commit in the history (`8594172`) does not build on its own: a file move
  was split across two commits.
