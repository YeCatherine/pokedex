# What the product does

Every feature of the web app, the Expo app and the services behind them, with
the measurements taken when each was built (dated; this machine, often under
heavy load from other work). The numbers re-measured for the current commit
are in the [README](../README.md#results).

## Explore: smart faceted search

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

## Smart search: Find, Ask, Describe and Agent in one place

The web app's Smart search is one popup with four modes: **Find** (instant
ranking on the device, merged with the search service's matches when there
is one), **Ask**, **Describe** and **Agent** (when the API offers it). It
opens from the header, ⌘K / Ctrl+K or `/`, from Explore's "Ask AI about
“<query>”", from the `/ask` and `/describe` deep links and from
`?smart=<query>` on any page (Ask when the build has the search service,
otherwise Find). Source: `packages/pokedex/src/features/smart-search/`. The
Expo app has the same shape: one Search screen with Find, Ask, Describe and
Agent modes (`mobile/app/search.tsx`).

## Camera: photo search and card reader

`/camera` has two tabs, `?mode=who` and `?mode=card`. Both run in the
browser, download only after the person agrees to the size shown, and then
work offline; no photo leaves the device.
The desktop app leaves the page out: its content security policy allows
neither download.

**Who is this?** compares a photo with the official artwork of the 1,025
species, using CLIP ViT-B/32 (q8) on WebGPU, or WebAssembly without it. The
first download is about 118 MB. On pictures that are not in the index the
right species came first for 93.9% of HOME renders but only 55.7% of the
small game sprites. WebAssembly was the faster backend on the machine
measured ([results](../services/search/evals/results/clip.md)). Photos of
real toys and drawings were not measured.

**Read my card** reads the printed name with Tesseract.js (5 to 7 MB, one
language at a time) and the matcher in `@pokedex/core`, and says "Not sure"
rather than guess. On 400 synthetic cards it named 82.8% right and 1 wrong,
and was not sure of the rest; Korean and Chinese are the weakest
([results](../services/search/evals/results/card-ocr.md)). Real cards were
not measured.

## Ask: grounded answers, streamed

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
([ADR 0003](adr/0003-grounding-check-and-facts-fallback.md)).

The answer streams ([ADR 0002](adr/0002-sse-streaming-through-the-gateway.md)):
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
| Browser tests (API + Python service, desktop and mobile) | adapter suite: 79 passed, 1 skipped (2026-12-21) |

Details: [services/search/evals/results/search-rag.md](../services/search/evals/results/search-rag.md).
A later run in the provider comparison (2026-12-22,
[providers.md](../services/search/evals/results/providers.md)) measured 93.0%
grounded, with 10 of 142 falling back to the facts answer.
A later provider run on a much busier machine (load average 23 → 106) kept
93.7% of the model's answers (9 of 142 fell back), p50 1.6 s, p95 6.8 s:
[providers.md](../services/search/evals/results/providers.md).

## Describe it: find a creature by its looks, on the device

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
Details: [services/search/evals/results/browser-model.md](../services/search/evals/results/browser-model.md).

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

Details: [services/search/evals/results/describe-rag.md](../services/search/evals/results/describe-rag.md).

## Agent mode: questions that take several lookups

`POST /agent/stream` (relayed by pokedex-api) answers questions such as
"compare the two fastest water types" with a bounded loop of four typed,
read-only tools: `search`, `get_creature`, `compare`, `evolution`. A guard
refuses unsafe and off-topic questions before any tool runs. At most 6 tool
calls, 20 s and 4 000 model tokens; the final answer passes the same
grounding check. The rules planner is the default; `AGENT_LLM=ollama:qwen3:1.7b`
lets the model pick tool calls, and the rules take over when it fails
([ADR 0010](adr/0010-agent-mode-bounded-tool-loop.md)). The stream shows
the plan, each tool call and result, then the cited answer, in the web
app's Smart search (Agent mode) and in the Expo app.

| Planner (30 tasks: 22 answers, 4 off-topic, 4 unsafe) | Passed      | p50 / p95      | Tokens (30 tasks) |
| ----------------------------------------------------- | ----------- | -------------- | ----------------- |
| rules (default)                                       | 30/30, 100% | 1.08 / 2.57 ms | 0                 |
| `qwen3:1.7b` tool calling                             | 24/30, 80%  | 1.20 / 2.73 s  | 44 979            |

Six of the model's 16 kept answers were grounded but wrong (it compared the
wrong pair): the grounding check proves where a fact came from, not that the
right question was asked. Details: [agent-rules.md](../services/search/evals/results/agent-rules.md),
[agent-model.md](../services/search/evals/results/agent-model.md) and
[services/search/README.md](../services/search/README.md#agent-mode).

## Your data: bring your own catalogue

The **Your data** page (web builds with the API) uploads a CSV or JSON file
(or **Try the sample shop**), shows the inferred column roles (id, name,
searchable text, numbers, categories) and the problem rows, lets the person
correct the mapping, then searches and asks it with the same parser, hybrid
retrieval, streaming and grounding check
([ADR 0009](adr/0009-own-catalogue-column-mapping.md)). On a 34-question
eval over a 60-row outdoor-gear shop: recall@5 1.000, MRR 0.985 (gate 0.90),
facts answers 34/34 grounded, local model 32/34 kept. Limits: 1 MB,
5 000 rows, 4 catalogues per client and 16 per process, in one process's
memory; each client reads only its own
([ADR 0011](adr/0011-catalogues-per-client.md)). Full write-up:
[docs/custom-catalogue.md](custom-catalogue.md).

## Drops nearby (Rust service) with an OpenStreetMap map

Creatures from the catalogue drop in H3 map cells for 15 minutes; the Nearby
page lists them nearest first with distance and direction in words, and a
Catch button within 40 m. Spawns are a keyed hash of (seed, cell, window),
so nothing but catches is stored
([ADR](architecture/adr-drops-deterministic-spawns.md)); the server
checks range, time, travel speed and duplicates; the player's coordinates
are never stored or logged. Web flow: browser → pokedex-api (`dropsNearby`,
`catchDrop`) → [services/drops-rs](../services/drops-rs/README.md). Measured:
25 800 req/s, p99 4 ms on `GET /drops` (one process, this laptop,
2026-12-18). Enable with `VITE_DROPS=1` in the app and
`DROPS_SERVICE_URL` in the API.

The page opens at a default place (Amsterdam Centraal,
`VITE_NEARBY_DEFAULT`) with no permission prompt. An OpenStreetMap map
(Leaflet, lazy chunk) shows the current point, the 40 m catch circle and one
keyboard-operable marker per drop, kept in sync with the list. Place search
is an ARIA combobox over Nominatim (sent on Enter or Search only, at most 1
request/s, cached);
"Use my location" is opt-in, with words for every geolocation state. The
last place is kept in localStorage, rounded to 3 decimals.

The Expo app has the same list and place search, an OSM map on iOS and its
own plan of the drops on Android (see below): location
is asked for only when you press "Use my location" and only while the app is
open (expo-location, when-in-use), a typed place works the same way, and
replies are announced to screen readers. The words, device-token and
coordinate checks are shared through `@pokedex/core`.

### Maps and the OpenStreetMap usage policies

The default tile server (`tile.openstreetmap.org`) and place search
(`nominatim.openstreetmap.org`) are run by volunteers for light use under
the [tile](https://operations.osmfoundation.org/policies/tiles/) and
[Nominatim](https://operations.osmfoundation.org/policies/nominatim/) usage
policies. Checked against them on 2026-12-25:

| Policy point                                                       | Web app                                                                                                                             | Expo app                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visible attribution, linked to the copyright page                  | Leaflet's control, bottom right, on an opaque surface (`nearbyConfig.ts`; e2e `nearby-map.spec.ts`)                                 | "© OpenStreetMap contributors" link on the map (iOS); the Android plan shows no OSM data, so no attribution                                                                                                                                        |
| Tile requests identify the app                                     | The browser sends its own User-Agent and the page's Referer; no page sets a no-referrer policy (`tilePolicy.test.ts`)               | iOS: the platform's User-Agent, which names the app (CFNetwork), and no Referer (expected, not captured on the wire; the server sends real tiles). Android: `react-native-maps` sends a default User-Agent that cannot be changed, so no OSM tiles |
| Canonical tile URL, configurable without code changes              | `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, `VITE_MAP_TILE_URL`                                                               | Same URL, `EXPO_PUBLIC_MAP_TILE_URL` (`mobile/README.md`)                                                                                                                                                                                          |
| No bulk download, prefetch or offline tiles; HTTP caching honoured | Only the tiles in view are loaded; the service worker caches no map tile or place search (`runtimeRoute`, `offline/cachePolicy.ts`) | Only the tiles in view, through the platform's HTTP cache; no offline tile cache (`tileCachePath` unset)                                                                                                                                           |
| Nominatim: no autocomplete, at most 1 request/s, results cached    | Sent on Enter or Search only, never while typing; a 1 s gate and a 50-entry cache (`nominatim.ts`)                                  | Sent on "Find place" or the keyboard's Search key only; a 1 s gate and a 50-entry cache (`mobile/src/geo.ts`)                                                                                                                                      |
| Nominatim: identify the app                                        | The browser's Referer                                                                                                               | `User-Agent: PokedexMobile/1.0 (…)`                                                                                                                                                                                                                |

Fixed on 2026-12-25: web place search searched as you typed (debounced
700 ms), which the Nominatim policy forbids even when debounced; it now
searches only when submitted. The Android app requested OSM tiles with a
default User-Agent and was answered with the "Access blocked" picture; it now
draws its own plan unless another tile server is configured.

**More than light use, or offline maps, needs other servers.** Point
`VITE_MAP_TILE_URL` / `EXPO_PUBLIC_MAP_TILE_URL` at a self-hosted raster
server (for example
[openstreetmap-tile-server](https://github.com/Overv/openstreetmap-tile-server))
or a commercial provider that allows your use (MapTiler, Stadia Maps,
Thunderforest and others, usually with a key in the URL), and
`VITE_GEOCODER_URL` / `EXPO_PUBLIC_NOMINATIM_URL` at your own
[Nominatim](https://nominatim.org/release-docs/latest/admin/Installation/)
or a hosted geocoder with a Nominatim-compatible `/search`. Keep the
OpenStreetMap attribution for OSM-based tiles and add the provider's own.
The service worker leaves the configured tile and geocoder servers uncached
as well; caching a self-hosted server for offline use would be allowed but
is not built.

## Ops

![The Ops page after nine questions answered by a local model](demo/ops.png)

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
[docs/demo/ops-dark.png](demo/ops-dark.png).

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

## Tracing

Every request carries a W3C `traceparent` from the gateway to search, drops
and the model calls; GraphQL search and drops answers return their
`traceId`. The search service exports OpenTelemetry spans when
`OTEL_EXPORTER_OTLP_ENDPOINT` is set (`search`, `gateway.decide`,
`describe.retrieve`, `describe.generate`, `chat <model>` with token counts,
`invoke_agent` / `execute_tool` for the agent); search-rs and drops-rs emit
their own spans (tested in `tests/spans.rs`). Spans record lengths and
tokens, never question text or coordinates. See
[docs/runbook.md](runbook.md#logs-and-traces).

## Languages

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

## Offline, upstream safety and releases

- **Offline:** a service worker answers data network-first and artwork
  cache-first; captured species live in their own cache that browsing cannot
  evict. The collection itself is in localStorage (web) or AsyncStorage
  (native) and is never overwritten by a build that cannot read it.
- **Upstream safety:** the API rejects queries that could cost more than 201
  upstream reads, charges each client the estimated cost of every query,
  caps upstream traffic for the whole server and remembers 404s briefly
  ([ADR 0007](adr/0007-one-graphql-gateway.md)).
- **Releases:** the static live demo
  (https://yecatherine.github.io/pokedex/, 30 fixture creatures,
  guided tour) is deployed by hand with `.github/workflows/pages.yml`; a
  rollback is the same workflow run on the last good commit
  ([docs/rollback.md](rollback.md)), rehearsed by an e2e test. The
  Compose stack has its own runbook ([docs/runbook.md](runbook.md)).
