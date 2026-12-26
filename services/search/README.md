# Pokédex search service

A small Python service that answers questions about the catalogue, typed or
spoken the way people talk: `fast water creatures`, `what does ripplet
evolve into`, `glimerfin`, `a move that strikes from the shadows`.

## How it works

1. **Parse** (`query.py`): the question becomes a typed filter
   (`ParsedQuery`: types, move, ability, minimum stats, sort, evolution).
   Everyday words map to the catalogue's types (`fire` → `ember`,
   `ghost` → `shade`); creature names are matched with spelling forgiven.
2. **Filter**: only creatures matching every structured field remain.
3. **Retrieve twice**: BM25 over names, types, abilities, moves and their
   effects, and vector similarity from an `Embedder`. The default embedder
   hashes words and character trigrams (no model download, deterministic);
   a model-backed embedder implements the same interface.
4. **Fuse and re-rank**: reciprocal rank fusion of both lists, plus a bonus
   for names; superlatives (`fastest`) sort by the stat. Every hit says why
   it matched, and every stage is timed and traced.

Two corpora share one shape:

| Corpus | Species | Used by | Built by |
| --- | --- | --- | --- |
| `data/creatures.json` (default) | 30 fixture creatures | tests, evals, Rust parity, `pnpm dev:offline` | `scripts/export-corpus.cjs` |
| `data/pokeapi-corpus.json` | 1025 real species: types, abilities, base stats, the last 6 level-up moves with PokeAPI's short effects, evolutions and evolution items | `pnpm dev` (live) | `uv run python -m pokedex_search.live_corpus` (about 40 s, about 3,000 PokeAPI requests) |

`SEARCH_CORPUS` picks the corpus and `DESCRIBE_INDEX` the visual index;
`pnpm dev` sets both (and the drops service's `CATALOGUE_PATH`) to the real
files, so Find, Ask, Agent, Describe and Drops nearby all answer about real
species. Everyday type words resolve against the catalogue's own types:
"fire" is the fixtures' `ember` and PokeAPI's `fire`.

## Run

```bash
cd services/search
uv sync
uv run uvicorn pokedex_search.app:app --port 5310
curl -s localhost:5310/search -H 'content-type: application/json' -d '{"q":"fast water creatures"}'
```

## Evals

`evals/queries.jsonl` holds 142 questions in ten kinds (names, typos,
types in everyday words, two types, moves, effects, paraphrased effects,
evolution, superlatives, a type plus a quality). Their answers are computed
by `scripts/build-evals.cjs` in JavaScript from the corpus, not by the
service, so it cannot grade itself.

```bash
uv run python -m pokedex_search.evals          # exit 1 below evals/thresholds.json
uv run python -m pokedex_search.evals --ablate # what each part adds
```

Measured on this machine (2026-12-18):

| Configuration | recall@5 | MRR |
|---|---|---|
| full | 0.968 | 0.970 |
| no parser | 0.936 | 0.865 |
| vector only | 0.921 | 0.821 |
| lexical only | 0.718 | 0.667 |

The gate is recall@5 ≥ 0.95 and MRR ≥ 0.95; `tests/test_evals.py` proves
that the three weaker configurations fail it. **Weak spot:** paraphrased
effects that share no words with the catalogue (`a rainbow beam`) score
recall@5 0.51, because the default embedder only sees spelling, not
meaning. That is the case a model-backed embedder has to improve.

## Smart search: refine and grounded answers

`POST /search` takes two optional fields besides `q` and `k`:

- `filter`: the understood filter as the person edited it. A field given
  replaces what the question said (`null` or `[]` clears it); a field left out
  keeps it. The words used for ranking still come from `q`.
- `answer: true`: also return a one-sentence answer grounded in the top hits.

The response adds `facets` (how many creatures each type would give with the
other filters kept) and, when asked, `answer` and `answer_status`.

Answers are retrieval-augmented over the hits (`answer.py`):

1. The facts writer turns the parsed filter and the top hits into a sentence
   from catalogue facts ("reefray has the highest speed among water types
   (95), then ripplet (94)…"). Always available, deterministic, no model.
2. With `SEARCH_ANSWER_LLM=ollama:qwen3:1.7b` (or `llamacpp:…`) a local model
   writes the answer from the same facts through the Model Gateway.
3. The final answer passes through `grounded()`. It checks citations, catalogue
   names and numbers. For explicit claims such as "80 HP" or "speed 95" it
   checks the value against that creature's stat. This rule covers common
   English phrasing and does not verify every natural-language assertion.
   Streamed drafts are provisional. A failed check replaces the draft with facts.
   The span `search.answer` records the provider, model, tokens, latency and status.

Results over the 142 eval questions: [evals/results/search-rag.md](evals/results/search-rag.md)
(local model: 133/142 grounded, p50 675.7 ms).

## Bring your own catalogue

Any CSV or JSON of items (not creatures) goes through the same pipeline:
hybrid retrieval (BM25 + embedder, RRF), filters the columns allow,
grounded answers and streaming. Code: `src/pokedex_search/catalogues/`;
the full write-up with limits and measured results is
[docs/custom-catalogue.md](../../docs/custom-catalogue.md).

| Endpoint | What it does |
|---|---|
| `POST /catalogues` | `{name, content, format?, mapping?}` → 201 with the id, the column mapping (inferred unless given) and every row error; 413 over 1,000,000 bytes, 422 for an unusable file |
| `GET /catalogues/{id}` | the same summary; 404 once the catalogue is gone, or for another client's catalogue |
| `POST /catalogues/{id}/search` | `{q, k, answer}` → hits with their row values, the understood filter, facets, the answer |
| `POST /catalogues/{id}/search/stream` | the `/search/stream` events: `hits`, `delta`, `final` |

Catalogues are held per client: every route reads the `x-catalogue-owner`
header (pokedex-api sets it from its opaque client id; a caller without it
uses the `""` namespace) and only that namespace can read a catalogue. A
client holds 4 (`limits.max_catalogues`; its next upload drops its own least
recently used one); the process holds 16, and when full drops the least
recently used catalogue of the client holding the most. The store is locked
across FastAPI's worker threads; indexing runs outside the lock.
[ADR 0011](../../docs/adr/0011-catalogues-per-client.md).

```bash
uv run python -m pokedex_search.catalogues.evals          # exit 1 below evals/custom/thresholds.json
uv run python -m pokedex_search.catalogues.evals --ablate
```

The sample is an invented outdoor-gear shop (`data/samples/outdoor-gear.csv`,
60 rows; `outdoor-gear-with-errors.csv` shows the row errors), with 34
labelled questions in `evals/custom/outdoor-gear.jsonl`.

## Model Gateway

One contract per model job, several providers behind each, picked by one
string, so the service, the evals and the comparison use the same names.

| Job | Contract | Providers |
|---|---|---|
| Embeddings | `Embedder` (`embed` for documents, `embed_query` for questions) | `hashing` (built-in, default), `ollama:<model>`, `llamacpp:<model>`, `vllm:<model>`, `transformersjs:<model>` |
| Re-ranking | `Reranker` (orders the top 8 candidates) | `ollama:<model>`, `llamacpp:<model>`, `vllm:<model>`, `anthropic:<model>` |
| Routing | `DecisionModel` (intent: lookup, filter, evolution, describe) | character n-grams + logistic regression (scikit-learn), no LLM |

```sh
SEARCH_EMBEDDER=ollama:nomic-embed-text SEARCH_RERANKER=ollama:qwen3:1.7b uv run uvicorn pokedex_search.app:app --port 5310
```

Ollama, llama.cpp `llama-server` and vLLM all serve the OpenAI-compatible API,
so one client covers them (`OLLAMA_URL`, `LLAMACPP_URL`, `VLLM_URL` +
`VLLM_API_KEY`). The hosted provider uses the official `anthropic` SDK with
credentials from the environment (`ANTHROPIC_API_KEY` or an `ant auth login`
profile).

**How a question flows.** Retrieval runs first (filters, BM25, vectors). The
decision model then names the intent; only `describe` questions ("an attack
that leaves the target burned") are sent to the re-ranker, so names, filters
and evolution questions never pay for a model call. The re-ranker answers
with structured output whose items are limited to the candidate names (JSON
schema `enum`); anything else it says is dropped, and names it leaves out
keep their retrieval order. If the provider fails, times out or declines,
the retrieval order is kept and the failure is recorded in the trace.

**Hosted (Claude).** `claude-opus-5-5` at low effort (ordering eight short
descriptions is a small task), structured output, and server-side fallback
(`fallbacks: "default"`): if the model declines, the API retries on a
fallback model, and the cost is computed for the model that actually
answered. Prices come from a table (`gateway/prices.py`, Anthropic's list as
of 2026-11-03); a model not in the table gets no cost rather than a guess.

**Decision model.** Trained at start-up (about 0.04 s) on 484 templated
questions built from the catalogue, written separately from the evals; a test
checks that no training question equals an eval question. On the 142 eval
questions it picks the right intent 138 times (0.972). The templates were
revised once after the first measurement (0.81), so treat 0.972 as measured on
data the templates were adjusted for, not as a held-out score. The trained
weights are exported to `data/decision-model.json` (`python -m
pokedex_search.golden`) for the Rust port the desktop app runs; a test fails
when they no longer match this model.

### Same evals, every provider

```sh
ollama pull nomic-embed-text && ollama pull all-minilm && ollama pull qwen3:1.7b
llama-server -m <nomic-embed-text GGUF> --embedding --port 5320   # optional
(cd inbrowser && npm ci && npm start)                              # optional, port 5330
uv run python -m pokedex_search.compare hashing ollama:all-minilm transformersjs:Xenova/all-MiniLM-L6-v2 \
  ollama:nomic-embed-text llamacpp:nomic-embed-text --rerank ollama:qwen3:1.7b
```

Measured by `python -m pokedex_search.compare` on arm64 Darwin 27.2.0, Python 3.13.17; 142 eval cases, latency = embedding the query + search, one query at a time after a warm-up.

| Provider | recall@5 | MRR | paraphrase recall@5 | effect recall@5 | p50 ms | p99 ms | memory MB | LLM calls (tokens in/out) | cost |
|---|---|---|---|---|---|---|---|---|---|
| `hashing` | 0.968 | 0.970 | 0.511 | 0.978 | 0.55 | 0.88 | in-process | — | $0 (local) |
| `ollama:all-minilm` | 0.976 | 0.979 | 0.659 | 0.956 | 9.54 | 32.03 | 25 (ollama /api/ps) | — | $0 (local) |
| `transformersjs:Xenova/all-MiniLM-L6-v2` | 0.975 | 0.979 | 0.644 | 0.956 | 1.95 | 4.1 | 151 RSS (transformersjs process) | — | $0 (local) |
| `ollama:nomic-embed-text` | 0.980 | 0.980 | 0.711 | 0.978 | 12.41 | 17.29 | 353 (ollama /api/ps) | — | $0 (local) |
| `llamacpp:nomic-embed-text` | 0.980 | 0.980 | 0.711 | 0.978 | 5.7 | 10.7 | 262 file + 33 RSS (llama-server) | — | $0 (local) |
| `hashing + rerank ollama:qwen3:1.7b` | 0.969 | 0.975 | 0.533 | 0.978 | 1.16 | 770.88 | in-process; reranker 5101 (ollama /api/ps) | 14 (6177/639) | $0 (local) |
| `ollama:all-minilm + rerank ollama:qwen3:1.7b` | 0.979 | 0.994 | 0.719 | 0.956 | 12.26 | 986.55 | 25 (ollama /api/ps); reranker 5101 (ollama /api/ps) | 14 (6130/676) | $0 (local) |
| `transformersjs:Xenova/all-MiniLM-L6-v2 + rerank ollama:qwen3:1.7b` | 0.980 | 0.990 | 0.726 | 0.956 | 2.89 | 902.04 | 104 RSS (transformersjs process); reranker 5101 (ollama /api/ps) | 14 (6173/667) | $0 (local) |
| `ollama:nomic-embed-text + rerank ollama:qwen3:1.7b` | 0.983 | 0.987 | 0.748 | 0.978 | 14.32 | 854.38 | 353 (ollama /api/ps); reranker 5101 (ollama /api/ps) | 14 (6209/650) | $0 (local) |
| `llamacpp:nomic-embed-text + rerank ollama:qwen3:1.7b` | 0.983 | 0.987 | 0.748 | 0.978 | 11.93 | 706.33 | 262 file + 30 RSS (llama-server); reranker 5101 (ollama /api/ps) | 14 (6209/657) | $0 (local) |

What it shows:

- A real embedding model lifts the weakest kind, paraphrases, from 0.511 to
  0.711 recall@5; the same GGUF gives the same quality under Ollama and
  llama.cpp.
- The in-browser model (Transformers.js, the q8 ONNX export of
  all-MiniLM-L6-v2, about 23 MB) is nearly as good as the same model in F16
  under Ollama (0.975 vs 0.976 recall@5, paraphrases 0.644 vs 0.659) and the
  fastest real model here, because it is small and runs in-process in Node.
  It is the candidate for embedding questions on the device, offline.
- The routed re-ranker runs on 14 of 142 questions (the rest never call a
  model) and adds a little more: paraphrases 0.711 → 0.748, MRR 0.980 → 0.987
  on top of `nomic-embed-text`. It can only reorder the top 8, so it cannot
  recover a match retrieval missed.
- The cost is latency on those 14 questions: p99 rises from tens of
  milliseconds to about one second. Median latency barely moves.
- Memory: Ollama's figure is what `/api/ps` reports for the loaded model;
  for llama.cpp the GGUF file size plus the resident memory of the process on
  the port (weights are memory-mapped into unified memory, so resident memory
  alone under-reports).

Not measured, and why:

- **Hosted (Claude)**: tested against recorded answers in the documented
  response shape only. A run costs money, which this repository's rules do
  not allow without the owner's approval; the comparison prints the cost per
  run when one is made (`--rerank anthropic:claude-opus-5-5`).
- **vLLM**: client, key handling and request shape tested against recorded
  answers; serving needs an NVIDIA GPU this machine does not have.
- **A real browser**: `inbrowser/server.mjs` runs Transformers.js in Node
  (onnxruntime-node on the CPU) behind the same `/v1/embeddings` API, with
  the model files a browser would download. Node offers no WASM backend, and
  browser latency (WASM or WebGPU) has not been measured.
- **Fine-tuned re-ranker**: data export runs and is tested; the Unsloth
  LoRA recipe and GGUF export (`finetune/`) need an NVIDIA GPU and were not
  run.
- **Rust**: `../search-rs` ports the retrieval path (same top 10 on all 142
  questions) and compares latency, throughput and memory with this service
  (`python -m pokedex_search.vs_rust`); see its README.
- **Larger local LLM**: an 8.5B model quantised to NVFP4 generated about 80
  tokens in 5 minutes on this Mac under load, so it was dropped for a 1.7B
  model.

### Streaming answers

`POST /search/stream` takes the same body as `/search` and answers with
server-sent events:

| Event | When | Data |
|---|---|---|
| `hits` | at once, before any model call | the whole search result (`answer_status: "pending"`) |
| `delta` | as the model writes | `{"text": "..."}`, the next characters of the draft answer |
| `final` | once | `{"answer", "answer_status"}`: the checked answer |

The model still replies with structured output (`{"answer", "cited"}`), so
the reply can be checked; `gateway/stream_json.py` reads the `answer` string
out of the JSON while it arrives, escapes included. The deltas are a draft:
`final` carries the model's text only if it passes the same grounding check
as `/search`, otherwise the facts answer, which replaces the draft on the
page. If the connection to the model drops halfway, `final` is the facts
answer with the reason (`unavailable`, `timeout`). Stopping the request
closes the request to the model, so it stops generating. The `search.answer`
span records `pokedex.llm.streamed` and `pokedex.llm.ttft_ms` (time to the
first character).

Measured once on this Mac with Ollama `qwen3:1.7b`, 3 runs of "fastest water
creature": `hits` arrived after 67, 3 and 3 ms; the whole answer after 4.06 s
(first run, model loading), 0.56 s and 0.48 s. The model's answer was one word
("reefray") each time: grounded, but short.

### Traces

Every model call is a span (`gateway.rerank`, `search.answer`,
`describe.generate`) with the same fields, set by one helper
(`gateway/telemetry.py`): the OpenTelemetry GenAI attributes
`gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`,
`gen_ai.response.model`, `gen_ai.usage.input_tokens` and
`gen_ai.usage.output_tokens`, plus `pokedex.llm.latency_ms` and
`pokedex.llm.cost_usd`. Local models (Ollama, llama.cpp, vLLM,
Transformers.js) are recorded at $0; a hosted model without a published price
gets no cost rather than a guess. `tests/test_telemetry.py` fails if one
span drifts from the others. The decision is a `gateway.decide` span with the
intent and confidence. The same numbers come
back in the `/search` answer (`route`, `llm`).

## Agent mode

`POST /agent/stream {"q": "..."}` answers questions that take more than one
lookup ("compare the two fastest water types", "which ghost creature is
heaviest and what does it evolve into") with a bounded loop of typed,
read-only tools over the catalogue (`agent/`):

| tool                 | does                                                        |
| -------------------- | ----------------------------------------------------------- |
| `search(filter)`     | the hybrid search with a typed filter (types, sort_by, ...) |
| `get_creature(name)` | one catalogue entry, spelling forgiven                      |
| `compare(names)`     | two to four creatures stat by stat, who is ahead on each    |
| `evolution(name)`    | the whole evolution chain and any item it needs             |

Server-sent events, framed like `/search/stream`: `plan` (planner, intent,
steps, limits, `trace_id`), then `tool_call` and `tool_result` for each step,
`delta` (the draft) and `final` (`answer`, `answer_status`, `planner`,
`fallback`, `stopped_by`, `refusal`, `steps`, `usage`).

- **Guard first.** Unsafe requests (harm, break-ins, "ignore your
  instructions", "print the system prompt") and questions that are not
  about the catalogue get a polite refusal (`answer_status: refused`)
  before any tool runs. A question that names a creature, type, move,
  ability, stat or evolution is in scope; for the rest a char-n-gram scope
  model (the decision model's recipe, trained on its in-scope questions and
  on off-topic templates in `agent/guard.py`) decides. The decision model's
  intent is in the plan.
- **Bounds.** At most `AGENT_MAX_STEPS` tool calls per planner (6),
  `AGENT_MAX_TIME_MS` of wall time (20000) and `AGENT_MAX_TOKENS` model
  tokens (4000). A limit ends the loop; `stopped_by` says which, and the
  answer is written from the results so far.
- **Grounded.** The final answer passes the same check as search answers:
  every creature it names is in a tool result (or the question), every
  number is in a cited tool result. A model answer that fails it is
  replaced by the facts answer from the rules' plan (`fallback: rules`).
- **Planners.** The rules planner (default) builds the plan from the
  search's parser and the decision model; a later step may use an earlier
  one's results (search, then compare what it found). `AGENT_LLM=ollama:qwen3:1.7b`
  lets the model pick each tool call instead (OpenAI-compatible `tools`).
  The model may correct one invalid call, is asked once to look things up
  if it answers before calling a tool, and a tool call written as text is
  read as a call; a second invalid call, an error from the model server or
  an ungrounded answer hands over to the rules.
- **Observed.** Each tool call is an `execute_tool <name>` span
  (`gen_ai.operation.name`, `gen_ai.tool.name`, `gen_ai.tool.call.id`,
  `pokedex.tool.latency_ms`) under one `invoke_agent pokedex-agent` span;
  model turns are `chat <model>` spans with token counts. Each run is
  counted in the Ops window as route `agent`; `GET /metrics/summary` adds
  `tools` (calls, errors, p50/p95 latency by tool) and `agent` (requests,
  refusals, planner, limits hit). The API's `/ops/summary` does not relay
  those two blocks yet.

### Agent evals

`evals/agent_tasks.jsonl`: 30 tasks (22 answers across all four tools,
including typos, chained steps and descriptive questions; 4 out of scope;
4 unsafe), written apart from the guard's templates (a test checks).
A task passes when it is refused for the right reason, or when the answer
cites the expected creatures, contains the expected values and the run
called the expected tools. `tests/test_agent_evals.py` fails below
`evals/agent_thresholds.json` (pass rate 0.95) for the rules planner.

```bash
uv run python -m pokedex_search.agent.evals                          # rules, exit 1 below threshold
uv run python -m pokedex_search.agent.evals --llm ollama:qwen3:1.7b  # model planner, report only
```

Measured on an Apple M3 Max (36 GB) with Ollama, on a machine busy with
other work; reports in `evals/results/agent-rules.md` and `agent-model.md`:

| planner                           | passed      | answer kept from the model | p50 / p95 latency | tool calls per task | tokens (30 tasks) |
| --------------------------------- | ----------- | -------------------------- | ----------------- | ------------------- | ----------------- |
| rules (default)                   | 30/30, 100% | n/a (facts answers)        | 1 ms / 3 ms       | 0.9                 | 0                 |
| `qwen3:1.7b` tool calling         | 24/30, 80%  | 16 of 22 answered          | 1.2 s / 2.7 s     | 1.17                | 44,979            |
| `qwen3:1.7b`, without the retries¹ | 28/30, 93%  | 5 of 22 answered           | 0.5 s / 1.7 s     | 1.2                 | 21,535            |

¹ An earlier build, before the corrections; two of its 30 questions were
worded differently (later reworded to keep them out of the training
templates).

The rules planner runs by default: `qwen3:1.7b` tool calling is not
reliable enough here. Without the corrections above it put tool calls in
its text, answered before looking anything up and invented argument values
(`sort_by: "fastest"`, `compare(["water", "water"])`), so 17 of 22 answers
came from the rules fallback (the 93% is mostly the fallback). With them it
keeps 16 answers, and 6 of those are grounded but wrong: it compared
ripplet with tidewhisk for "the two fastest water types" and took
shadewisp as the heaviest ghost. The grounding check proves where each
fact came from, not that the model asked the right question, so wrong
tool choices pass it. The guard's 8 refusals were right in every run.

## Ops metrics

`GET /metrics/summary` describes the last `METRICS_WINDOW` requests (default 500) to `/search`, `/search/stream`, `/describe` and the catalogue searches
and streams, from a ring buffer in this process (`metrics.py`):

- `latency_ms`: p50 and p95 (nearest rank) of each stage: `retrieval`,
  `first_token` (streams: request start to the first draft piece), `answer`
  and `total`, each with its sample `count`.
- `requests`: the total and the count by route.
- `answers`: by writer (`model` or `facts`) and by status; `fallback_rate`
  is the share of answers where a model was asked but the facts answer was
  served (ungrounded, timeout, unavailable, malformed); `grounded_rate` is
  the share of checked model answers that passed the check.
- `errors`: failed model calls (`model_timeout`, …) and requests that
  raised (`internal`), with the rate over all requests.
- `tokens` and `cost_usd`: totals and per request. Tokens of a model answer
  that failed the grounding check are counted: they were paid for. Local
  models cost $0; a hosted model without a published price is counted in
  `unpriced_requests`, never guessed.

Nothing personal is kept: no question text, hits or answer text, only the
question's length. Rates are `null` (not 0) while nothing was measured. The
window is per process and starts empty on restart; for history, export the
traces below.

## Tracing

OpenTelemetry spans for the request and each stage (`search.parse`,
`search.filter`, `search.lexical`, `search.vector`, `search.fuse`).
An incoming W3C `traceparent` makes them part of the caller's trace, and
the response carries `trace_id`. Set `OTEL_EXPORTER_OTLP_ENDPOINT` to send
them to a collector.

## Checks

```bash
uv run ruff check . && uv run ruff format --check . && uv run pytest -q
uv run python -m pokedex_search.agent.evals   # the agent eval threshold
```

CI: `.github/workflows/search.yml`, started by hand.
