# Deploy: one host, one command

The whole Pokédex (web app, API gateway, search, drops and the offline
catalogue) as containers on one machine with Docker Compose. Optional: a local
model (Ollama) for written answers, behind the `local-llm` profile. Operating
it day to day: [docs/runbook.md](../docs/runbook.md).

## Run it

Needs Docker Engine 24+ with Compose v2.20+ (for `depends_on.required` and
`additional_contexts`) and BuildKit.

```sh
cp deploy/.env.example deploy/.env
# set DROPS_SEED (openssl rand -hex 32); everything else has a working default
docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --build --wait
open http://127.0.0.1:8080/
```

With a local model writing the answers (downloads `qwen3:1.7b` on first start):

```sh
# in deploy/.env: SEARCH_ANSWER_LLM=ollama:qwen3:1.7b
docker compose -f deploy/compose.yaml --env-file deploy/.env --profile local-llm up -d --build --wait
```

## What runs

| Service   | Image (Dockerfile)                | Listens                                 | Health check (in the code)                                                    | Notes                                                                                                                                                                          |
| --------- | --------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| web       | `packages/pokedex/Dockerfile`     | 8080, published on `WEB_BIND:WEB_PORT`  | `GET /healthz` (`deploy/web/nginx.conf`)                                      | nginx (unprivileged): static build, SPA fallback, CSP and security headers, proxies `/graphql`, `/api/v2/`, `/search/stream`, `/agent/stream`, `/catalogues`, `/ops/summary` to api and `/sprites/`, `/fixtures/` to catalogue |
| api       | `packages/pokedex-api/Dockerfile` | 3100, published on 127.0.0.1 only       | `GET /health` (liveness), `GET /health/ready` (readiness of search and drops) | NestJS gateway: REST, GraphQL, cache, budgets                                                                                                                                  |
| search    | `services/search/Dockerfile`      | 5310 (internal)                         | `GET /health`                                                                 | FastAPI; hashing embedder and facts answers by default, no model needed                                                                                                        |
| drops     | `services/drops-rs/Dockerfile`    | 5350 inside the api's network namespace | `GET /health`                                                                 | Rust; SQLite on the `drops-data` volume                                                                                                                                        |
| catalogue | `deploy/catalogue/Dockerfile`     | 5203 (internal)                         | `GET /api/v2/pokemon-species?limit=1`                                         | The fixture server: 30 invented creatures and their art; the api's default upstream                                                                                            |
| ollama    | `ollama/ollama:0.13.5`            | 11434 (internal)                        | `ollama list`                                                                 | Profile `local-llm` only; `ollama-pull` pulls `OLLAMA_MODELS` once                                                                                                             |

Start order follows health, not just start: catalogue and search, then api,
then drops and web. Every container except ollama runs with a read-only root
file system, all capabilities dropped, `no-new-privileges`, an init process,
CPU and memory limits, `restart: unless-stopped` and rotated JSON logs
(10 MB x 5).

The images: multi-stage, base images pinned to version tags, non-root users
(`app` uid 10001 for search and drops, `node` for api and catalogue, uid
101 for nginx), a `HEALTHCHECK` in each. Each build context has its ignore
file (`.dockerignore` for the service directories; for builds from the
repository root, BuildKit's `<Dockerfile>.dockerignore` next to the
Dockerfile, so the root needs none).

## Design choices and limits

- **Offline by default.** The catalogue is the bundled invented data, so a
  fresh install shows a working product without internet access. Point
  `POKEAPI_UPSTREAM_URL` at a customer's PokeAPI-compatible source to serve
  their data; change the web build settings in `.env` to match.
- **One origin.** Browsers talk only to web; nginx proxies the API, so no CORS
  and no API port on the network. The api's port is published on loopback for
  operators.
- **drops shares the api's network.** `services/drops-rs/src/main.rs` binds
  `127.0.0.1` with no setting to change it, so in its own container nothing
  else could reach it. `network_mode: service:api` puts it on the api's
  loopback instead. The cost: drops cannot be scaled or reached on its own,
  and it has to be recreated whenever the api container is. A `HOST` setting
  in drops-rs would remove this (reported, not changed here).
- **No hosted model, by construction.** No API key is passed to any
  container, so the hosted re-ranker cannot be switched on from `.env`;
  model calls are local (Ollama) or none.
- **The api trusts one proxy.** `TRUST_PROXY_HOPS=1`: the api takes the
  client address from the `X-Forwarded-For` entry nginx appends, so rate
  limits and catalogue namespaces are per browser address, not one bucket
  for the site. Add one per extra proxy that appends the header (a TLS
  terminator in front of web), never more. Set `CLIENT_ID_SECRET` so client
  ids survive an api restart.
- **`OPS_TOKEN` closes the Ops summary to the web.** nginx does not add the
  token: injecting it there would open the summary to every visitor again.
  With it set, the web Ops page shows a 401 and operators read
  `127.0.0.1:${API_PORT}/ops/summary` with the bearer token.
- **The web build is configured at build time** (`VITE_*` are baked into
  the bundle by Vite). Changing a `WEB_*` setting means `up -d --build web`.

## Checks

```sh
node --test deploy/compose.test.mjs     # compose and Dockerfiles against the code
docker compose -f deploy/compose.yaml --env-file deploy/.env config --quiet
```

`compose.test.mjs` reads each service's code (the Nest health controller,
the FastAPI routes, the axum router, the fixture server, nginx.conf) and fails
when a health check probes a path or port the code does not serve, when a
`depends_on` does not wait on health, a service has no limits or restart
policy, a setting pokedex-api reads is not passed by compose (or defaults
to another value than the code's), a `${VAR}` is missing from
`.env.example`, or an image is
single-stage, unpinned, root or without a `HEALTHCHECK`. It also checks the
generated CSP, and that nginx proxies every endpoint the web app calls
(`features/*/api.ts`, `askStreamUrl`, `agentStreamUrl`): each one lands on a
`proxy_pass $api` location, streams have buffering off, and the upload
location accepts the api's own body limit. The CSP is checked against every
URL setting the web bundle reads (`VITE_*` in `config.ts` and
`nearbyConfig.ts`, at the values the image builds with): the Nearby map tiles
(`img-src`) and place search (`connect-src`) default to OpenStreetMap, and
`csp.mjs` takes `VITE_MAP_TILE_URL` / `VITE_GEOCODER_URL` from its
environment when a build overrides them (and, for one release, the old
`REACT_APP_*` names when the `VITE_*` ones are not set).

### Verified in this change (2026-12-20)

Docker's daemon was not running on the machine, so **no image was built and no
container was started**. What was run:

- `docker compose ... config --quiet`: valid (Compose v5.5.0), with and without
  `--profile local-llm`; with `DROPS_SEED` empty it stops with the intended
  "required variable DROPS_SEED is missing a value".
- `node --test deploy/compose.test.mjs`: all tests pass.
- Each image's build commands, run natively on macOS arm64 in a clean
  `git archive` copy of the repository: `uv sync --frozen --no-dev`;
  `cargo build --release --locked`; `pnpm install --frozen-lockfile`,
  the api build and `pnpm deploy --prod --legacy` (147 packages, 57 MB of
  node_modules); the web build with the image's settings (27 MB, one inline
  script) and `csp.mjs` (its hash matches one computed separately in Python).
- The images' start commands, run natively on ports 5730-5733: every
  health endpoint answered 200, `/health/ready` reported search and drops ok,
  and the exact drops health-check script from compose.yaml passed against
  the running binary (and failed against a closed port).

Not verified: building the images, the base image tags on every platform,
nginx accepting `nginx.conf` (no nginx locally), the SPA fallback, headers and
proxying through nginx, `read_only` and `cap_drop` at run time, Ollama in a
container, and hadolint (not installed).

## Observability: LLM traces and metrics

Every model call in the Pokédex is an OpenTelemetry span with the GenAI
attributes (`gen_ai.operation.name`, `gen_ai.provider.name`,
`gen_ai.request.model`, `gen_ai.usage.input_tokens`,
`gen_ai.usage.output_tokens`) plus `pokedex.fallback`: true when a model was
asked but its output was not served (the facts answer, the retrieval order or
the rules were used instead). A failed call also has span status ERROR and
`error.type`; an answer that fails the grounding check is a fallback, not an
error. The search service sets them (`services/search` `gateway/telemetry.py`);
pokedex-api adds one client span per call to the search service (no `gen_ai.*`
there: the gateway calls no model, and copying the fields would count each call
twice), so a trace starts at the gateway and the service's spans hang under it.
The Rust re-ranker in `services/search-rs` is not instrumented yet.

`deploy/observability/` runs the stack behind the compose profile
`observability`, so nothing starts unless asked and `pnpm dev` stays light:

| Service | Image | Host port (loopback) | Role |
| --- | --- | --- | --- |
| otel-collector | `otel/opentelemetry-collector-contrib:0.167.0` | 7271 (OTLP gRPC), 7272 (OTLP HTTP) | spans to Tempo; model-call spans to metrics (spanmetrics: calls and latency per provider, model, operation and fallback; signal_to_metrics: tokens and cost) |
| tempo | `grafana/tempo:2.10.11` | 7274 | traces, local disk, 24 h |
| prometheus | `prom/prometheus:v3.17.0` | 7273 | scrapes the collector; recording rules and the alert in `prometheus/rules/llm.yml` |
| grafana | `grafana/grafana:13.4.1` | 7270 | provisioned datasources and the dashboard "Pokédex · model calls" (anonymous read-only on loopback) |

```sh
pnpm obs:up                                             # the four containers, project pokedex-obs
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:7272 \
  SEARCH_ANSWER_LLM=ollama:qwen3:1.7b pnpm dev           # services export to the collector
open http://127.0.0.1:7270/                              # the dashboard
pnpm obs:e2e                                            # one Ask question -> its trace in Tempo -> metrics
pnpm obs:down
```

With the container stack instead, merge the files (one network, so the
collector is `otel-collector:4318`, the value `.env.example` suggests):

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318 docker compose -f deploy/compose.yaml \
  -f deploy/observability/compose.yaml --env-file deploy/.env --profile observability up -d --build --wait
```

In the container stack only search and drops get the variable today; the api
service in `deploy/compose.yaml` does not pass `OTEL_EXPORTER_OTLP_ENDPOINT`
yet, so its gateway spans export only when it runs natively.

**Dashboard.** Model calls, p95 latency, fallback rate, error rate, tokens per
call and estimated cost as totals for the time range; requests per second,
p50/p95 latency per provider (exemplars link to the trace), tokens per call
per model, fallback and error rate per provider, cost per model, and a table
of recent model-call traces from Tempo. **Cost is an estimate:** the search
service prices each call from the table in `gateway/prices.py`; local models
(Ollama, llama.cpp, vLLM, Transformers.js) count as $0, and a hosted model
without a listed price is left out, never guessed.

**Alert.** `LlmLatencyP95AboveBudget`: p95 of one model call above 4000 ms
for 5 minutes, per provider (Prometheus evaluates it; Grafana lists it). The
budget sits well above what was measured here (answers about 0.5-0.7 s at p50,
agent turns 2.7 s at p95) and below the api's 20 s answer timeout. No
Alertmanager is configured, so it shows as firing in Prometheus and Grafana
and notifies nobody.

**Checks.** `pnpm obs:test` (`observability.test.mjs`) reads the files against
each other and against the code: the spanmetrics dimensions are the agreed
GenAI attributes and `telemetry.py` sets each of them; every metric and label
the rules and the dashboard query is one the collector produces; ports, host
names and datasource ids line up; every service is behind the profile, pinned,
limited and on loopback. `e2e.mjs` asks one question through the gateway and
fails unless Tempo has the trace with the gateway span as its single root, a
model-call span with every GenAI attribute and token counts, and Prometheus
rises by exactly that call and its tokens. It asks one question first to load the
model, so ask nothing else while it runs.
