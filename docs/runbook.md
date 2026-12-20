# Runbook: Pokédex on Docker Compose

For the people who run the stack in `deploy/`. What each part is and why it
is built this way: [deploy/README.md](../deploy/README.md). All commands run
from the repository root; to keep them short:

```sh
alias dc='docker compose -f deploy/compose.yaml --env-file deploy/.env'
```

Add `--profile local-llm` to `dc` when the local model is in use, or the
commands will not see the `ollama` services.

## Start

1. `cp deploy/.env.example deploy/.env`, then set `DROPS_SEED`
   (`openssl rand -hex 32`). Every other setting has a working default.
2. Pick the release: `IMAGE_TAG` (a commit hash or version). It also appears
   in the web app's footer, so support can tell which release someone sees.
3. `dc up -d --build --wait`. `--wait` returns when every container is
   healthy, or fails naming the one that is not.
4. Check: `dc ps` (every service `healthy`), then
   `curl -s 127.0.0.1:3100/health/ready` (below), then open
   `http://127.0.0.1:8080/`.

Stop with `dc down` (volumes, so drops' catches and the downloaded models,
are kept). `dc down -v` also deletes them; back up first (see Rollback).

## Health and readiness

| Check               | Command                                                                                                                           | Healthy answer                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| web liveness        | `curl -s 127.0.0.1:8080/healthz`                                                                                                  | `ok`                                                                                                |
| api liveness        | `curl -s 127.0.0.1:3100/health`                                                                                                   | `{"status":"ok"}`                                                                                   |
| **stack readiness** | `curl -s 127.0.0.1:3100/health/ready`                                                                                             | `{"status":"ok","dependencies":{"search":{"configured":true,"ok":true,"latencyMs":…},"drops":{…}}}` |
| search              | `dc exec search python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:5310/health').read().decode())"` | `{"status":"ok","documents":30,"embedder":"hashing-trigram-512"}`                                   |
| drops               | `dc exec api wget -qO- http://127.0.0.1:5350/health`                                                                              | `{"species":30,"status":"ok","window_s":900}`                                                       |
| catalogue           | `dc exec catalogue wget -qO- "http://127.0.0.1:5203/api/v2/pokemon-species?limit=1"`                                              | JSON with `"count":30`                                                                              |

`/health/ready` answers 200 either way; read `status`. `degraded` means the
catalogue still works but search (Ask, Describe) or drops (Drops nearby) does
not answer; the failing dependency carries `error`: `timeout`,
`unreachable` or `answered <status>`. It probes each with a 1 s limit and
never touches the catalogue upstream, so it is safe to poll every few seconds.

The healthy answers above are the ones the services gave when their start
commands were run outside containers on 2026-12-20; the commands through
`dc exec` have not been run (no Docker daemon on that machine).

## Logs and traces

- `dc logs -f --tail=100 api search drops web`. Logs are JSON files rotated
  at 10 MB x 5 per container (`docker inspect` shows the path).
- **web**: nginx access log, one line per request.
- **api**: errors and warnings only (Nest logger set to `error`, `warn`).
- **search**: uvicorn access lines.
- **drops**: one JSON line per request, never coordinates:
  `{"route":"catch","area_res7":"…","outcome":"too-fast","trace_id":"…"}`.
  Count outcomes with `dc logs drops | grep -o '"outcome":"[^"]*"' | sort | uniq -c`.
- **Trace ids.** Every GraphQL search and drops answer carries `traceId`;
  the api forwards the W3C `traceparent` to search and drops, so one id
  follows a request across services. Ask a user for the id, then grep the
  logs for it.
- **Traces.** Set `OTEL_EXPORTER_OTLP_ENDPOINT` (an OTLP/HTTP collector, for
  example `http://otel-collector:4318` on the same network) and recreate
  search and drops. Search exports a span per stage (`search.parse` …
  `search.fuse`) and per model call (`gateway.rerank`, `search.answer`,
  `describe.generate`); drops exports `drops`/`catch` with stage spans.
  The api propagates trace context but exports no spans of its own.

## Rollback

Every image is tagged `${IMAGE_REGISTRY}/<service>:${IMAGE_TAG}`, so a
release is one tag and a rollback is the previous one.

1. Before each upgrade, keep the old images (`docker image ls pokedex/*`)
   and back up drops' database:
   `dc cp drops:/data/drops.sqlite ./backup-drops-$(date +%F).sqlite`.
2. Roll back: set `IMAGE_TAG` in `deploy/.env` to the last good tag, then
   `dc up -d --no-build --wait`. Compose recreates only the containers whose
   image changed.
3. If drops' data must go back too: `dc stop drops`,
   `dc cp ./backup-drops-<date>.sqlite drops:/data/drops.sqlite`,
   `dc start drops`.
4. Browsers: `index.html` and `service-worker.js` are served `no-cache`, so
   the rolled-back web build is found on the next visit; installed users get
   the "new version" prompt, as described in [rollback.md](rollback.md) for
   the static site.
5. Confirm with `/health/ready` and the release id in the app's footer.

## Rotating configuration

- Edit `deploy/.env`, then `dc up -d --wait`: Compose recreates only the
  services whose settings changed.
- **`WEB_*` settings are build-time** (baked into the bundle): `dc up -d --build --wait web`.
- **After recreating api, recreate drops too** (it lives in the api's network
  namespace): `dc up -d --force-recreate --wait api drops`. Compose restarts
  drops with api (`depends_on … restart: true`), but recreating api with
  `up` can still leave drops on the old namespace; see Common failures.
- **`DROPS_SEED`** decides where creatures spawn. Rotating it moves every
  spawn at once; existing catches are kept. Rotate it when it may have leaked
  (with the seed, someone can predict spawns), ideally between spawn windows
  (`window_s`, 900 s).
- **Switching the model**: set `SEARCH_ANSWER_LLM` (and `OLLAMA_MODELS` so
  it is pulled), `dc --profile local-llm up -d --wait`. Empty
  `SEARCH_ANSWER_LLM` turns written answers back to catalogue facts, the
  safe fallback, with no restart of anything but search.
- Invalid numbers stop the api at start with a message such as
  `UPSTREAM_TIMEOUT_MS must be an integer from 1 to …`; `dc logs api` shows it.

## Scaling

- **search**: stateless; `dc up -d --scale search=3` and Docker's DNS spreads
  new connections. Each replica holds the catalogue index in memory.
- **api**: one replica. drops is attached to the api's network namespace,
  and each api keeps its own cache and rate-limit counters. Scaling it needs
  drops-rs to bind a configurable address (then drops gets its own
  container and `DROPS_SERVICE_URL=http://drops:5350`).
- **drops**: one replica: SQLite on a single volume is one writer.
- **web**: stateless, but its port is published; for more than one, put a
  load balancer in front and remove `ports`.
- **ollama**: the expensive part. The limits (4 CPUs, 8 GB) are a starting
  point for a 1.7B model, not a measured size; on a GPU host, add the GPU
  reservation for your runtime. Model calls go only to "describe" questions
  (re-ranker) and to answers when `SEARCH_ANSWER_LLM` is set.
- Limits are in `deploy.resources.limits`; raise a memory limit when
  `docker stats` shows a container near it or `dc ps` shows restarts.

## Common failures

| Symptom                                                                                                            | Cause                                                                                                                            | Fix                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `error while interpolating services.drops.environment.DROPS_SEED: required variable DROPS_SEED is missing a value` | `DROPS_SEED` empty in `deploy/.env`                                                                                              | Set it (`openssl rand -hex 32`).                                                                                                                 |
| `Cannot connect to the Docker daemon`                                                                              | Docker (or OrbStack) not running                                                                                                 | Start it; `docker info` must answer.                                                                                                             |
| `Bind for 127.0.0.1:8080 failed: port is already allocated`                                                        | Something else uses the port                                                                                                     | Change `WEB_PORT` (or `API_PORT`).                                                                                                               |
| `/health/ready` shows `"drops":{"configured":true,"ok":false,…,"error":"unreachable"}` after an api update         | drops kept the old api container's network namespace                                                                             | `dc up -d --force-recreate --wait drops`                                                                                                         |
| `/health/ready` shows `"search":{…"ok":false,"error":"timeout"}`                                                   | search overloaded or still starting (`start_period` 30 s)                                                                        | `dc logs search`; `docker stats`; scale search or raise its CPU limit.                                                                           |
| Many users get HTTP 429 at once                                                                                    | The api limits per client address, and behind nginx every browser has nginx's address (the api does not trust `X-Forwarded-For`) | Raise `RATE_LIMIT` to a site-wide figure. Lasting fix: the api trusting the proxy (reported, not in this change).                                |
| Web loads, but the catalogue shows an error and the browser gets 502 on `/graphql`                                 | api not running or unhealthy                                                                                                     | `dc ps`, `dc logs api`; nginx resolves api per request, so it recovers when api does.                                                            |
| Ask answers, but `answerStatus` is `unavailable` or `timeout` with `SEARCH_ANSWER_LLM` set                         | Model not pulled yet, ollama down, or slower than `SEARCH_ANSWER_TIMEOUT_MS`                                                     | `dc --profile local-llm logs ollama-pull ollama`; `dc --profile local-llm run --rm ollama-pull`. Answers fall back to catalogue facts meanwhile. |
| Pictures missing after pointing `POKEAPI_UPSTREAM_URL` at a live source                                            | The web build still asks the offline catalogue for art                                                                           | Set `WEB_SPRITE_BASE_URL` and `WEB_VISUAL_INDEX_URL` as in `.env.example`, then `dc up -d --build web`.                                          |
| drops restarts with a panic mentioning `database`                                                                  | `/data` not writable (a volume created by hand with other ownership)                                                             | Back up the file, then recreate the volume so it takes the image's ownership (uid 10001).                                                        |
| Browser console: "Refused to execute inline script because it violates … Content-Security-Policy"                  | `index.html` changed but the image was not rebuilt from the same build                                                           | Rebuild web; the CSP hash is computed from the built `index.html` (`deploy/web/csp.mjs`).                                                        |

## What to watch

- **Latency.** p50 and p95 of `POST /graphql` from the nginx access log or a
  probe, and `latencyMs` per dependency in `/health/ready`. Baseline,
  measured on 2026-12-20 with the services run natively on a Mac (not in
  containers, load average 20.8): GraphQL search with a facts answer, 25
  requests, p50 12.0 ms, p95 46.1 ms; one readiness probe saw search 26 ms
  and drops 7 ms. Container latency has not been measured. Alert when p95
  stays well above the baseline you measure on your own host.
- **Fallback-to-facts rate** (only meaningful with `SEARCH_ANSWER_LLM` set).
  Every answer has a status: `ok` (the model's answer passed the grounding
  check), or why the catalogue-facts answer replaced it (`ungrounded`,
  `timeout`, `unavailable`, …; `stopped` when the person pressed Stop).
  Rate = non-`ok` / all answered, from the `search.answer_status` span
  attribute, or sampled from GraphQL `search(…, answer: true) { answerStatus }`.
  A rising `ungrounded` share means the model is drifting from the facts; a
  rising `timeout`/`unavailable` share means capacity or the model server.
- **Cost.** Each model call's span carries `gen_ai.usage.input_tokens`,
  `gen_ai.usage.output_tokens` and `pokedex.llm.cost_usd`. Local models are
  recorded at $0. This compose file passes no hosted-model key, so hosted
  spend is $0 by construction; the costs to watch are the host's CPU, memory
  and (with a GPU) its hours, from `docker stats`.
- **Saturation and errors.** Restarts (`dc ps`), memory against limits
  (`docker stats`), HTTP 429 and 5xx in the nginx log, `degraded` from
  `/health/ready`, and drops outcomes (a jump in rejected catches can mean
  a client bug or abuse).
