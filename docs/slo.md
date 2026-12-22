# Service level objectives for the GraphQL gateway

The gateway (`packages/pokedex-api`, behind the web nginx at `/graphql`) is
what the web app, the Expo app and Compare call. This page sets the
objectives for its two read paths that carry most traffic, says why each
number was chosen, and records the load test that checks them. The objectives
live as data in [`scripts/load/slos.mjs`](../scripts/load/slos.mjs); the load
generator fails (exit code 1) when a run breaches them.

These are first-draft objectives for the compose stack on one host, set from
what the user sees and from the gateway's own timeouts. There is no
production traffic yet to derive them from, so revisit them once there is.

## What is covered

| Path   | Query                                                          | What it costs                                         |
| ------ | -------------------------------------------------------------- | ----------------------------------------------------- |
| list   | `species(first: 20 or 10)`, the `CatalogPage` query the clients use | the validated cache, or one catalogue read on a miss |
| search | `search(q, first: 10)` over eight fixed questions              | one call to the search service (2000 ms timeout)      |

Not covered: `pokemon` detail, `describe`, `dropsNearby`, the catch mutation,
the Ask and Agent streams, and written answers from a language model
(`answer` stays false). They have no objective yet.

## Objectives

Latency is measured at the client, from sending the request to reading the
whole JSON body, through nginx. Only requests that were served count towards
latency.

| Objective                          | Target                    | Why this number                                                                                                                                                                                                      |
| ---------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| list p95                           | at most 150 ms            | A page of names should appear as fast as a tap feels instant (about 100 ms), with some room for the phone's network on top.                                                                                          |
| list p99                           | at most 400 ms            | The slow tail is a cache miss that reads the catalogue; it should still finish well inside a second.                                                                                                                 |
| search p95                         | at most 300 ms            | Search is typed into a box and the results replace the list, so it is held to roughly one beat of conversation.                                                                                                      |
| search p99                         | at most 1000 ms           | Half of `SEARCH_TIMEOUT_MS` (2000 ms). Beyond that the gateway starts returning `SEARCH_TIMEOUT`, so the tail must stay clear of it.                                                                                 |
| error rate                         | at most 0.5% (99.5% good) | Failures are 5xx, GraphQL errors, timeouts and network errors, as a share of requests that were answered or failed. Refusals are not counted (next row). With 270 requests per run, one failure still passes, two do not. |
| refused inside the limit           | none                      | A client that stays under the rate limit must never be refused.                                                                                                                                                      |
| refusal latency when overloaded    | p95 at most 100 ms        | When a client is far over its limit the gateway should say no quickly and cheaply, not queue the request. Nothing else may fail while it does.                                                                       |

### The rate limit shapes the test

Each client address may send `RATE_LIMIT` = 120 requests per 60 s (`deploy/compose.yaml`),
and a query is also charged its worst-case upstream reads against `READ_BUDGET`
= 600 per 60 s. Behind nginx the address is the one nginx saw, so a load
generator on one machine is one client. Two consequences:

- A test of the compose stack from one machine cannot measure throughput. It
  is capped at 120 requests a minute by design. So the latency and error
  objectives are checked with a **paced** run at 1.5 requests per second
  (90 a minute, 75% of the limit), and the limit itself is checked with an
  **overload** run.
- A **refusal (HTTP 429) is correct behaviour**, so it is reported on its own.
  It is not an error and its latency is not mixed into the latency of served
  requests.

To see what the gateway itself can do without the limiter, one extra run
sends only `list` queries to a gateway process on the host with
`RATE_LIMIT`, `READ_BUDGET` and `UPSTREAM_BUDGET` raised. That is a different
setup from the compose stack (see the caveats) and has no objective.

## Run it

The stack must be up (`docs/runbook.md`). From the repository root, with
Node from `.nvmrc`:

```bash
# objectives: a client inside its limit, 3 minutes
pnpm load:graphql --mode paced --rps 1.5 --duration 180 --concurrency 4 --docker-prefix pokedex-verify --out scripts/load/results/<date>-compose-paced

# the limiter: wait 60 s first so the client's window is empty
pnpm load:graphql --mode overload --concurrency 16 --duration 15 --out scripts/load/results/<date>-compose-overload

# gateway capacity: only against a gateway whose limits are raised
pnpm load:graphql --mode capacity --url http://127.0.0.1:7304/graphql --ops list --concurrency 8 --duration 20
```

Every option is described at the top of
[`scripts/load/graphql-load.mjs`](../scripts/load/graphql-load.mjs). The
generator has no dependencies (Node's `fetch`, a fixed number of workers and a
fixed duration); k6 is not installed here and autocannon is not in the
lockfile. Its percentile, classification and objective logic is covered by
`node --test scripts/load/load.test.mjs` (part of `pnpm check:scripts`).

## Results, 21 December 2026

Full output, with the machine and load for each run, is in
[`scripts/load/results/`](../scripts/load/results/). The machine was an Apple
M3 Max (14 cores, 36 GiB) that was also running other work, so the load
averages below are not those of an idle host.

| Run                                  | File                                                                                       | Result                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------- |
| Paced, 270 requests over 180 s       | [2026-12-21-compose-paced.md](../scripts/load/results/2026-12-21-compose-paced.md)         | all objectives met                      |
| Overload, 22,288 requests in 15 s    | [2026-12-21-compose-overload.md](../scripts/load/results/2026-12-21-compose-overload.md)   | all objectives met                      |
| Capacity, list only, local gateway   | [2026-12-21-local-capacity-list.md](../scripts/load/results/2026-12-21-local-capacity-list.md) | reported, no objective                  |

Paced run (compose stack, 1-minute load average 7.06 at the start, 5.84 at the end, 9.33 at its highest sample):

| Path   | Requests | Failed | p50 ms | p95 ms | p99 ms | Objective p95 / p99 |
| ------ | -------- | ------ | ------ | ------ | ------ | ------------------- |
| list   | 135      | 0      | 2.5    | 10.5   | 19.4   | 150 / 400 ms        |
| search | 135      | 0      | 5.7    | 18.0   | 24.2   | 300 / 1000 ms       |

No request was refused and none failed.

Overload run (16 workers, one client, load average 9.62 at the start): of 22,288 requests,
120 were served (exactly the per-client limit), 22,168 were refused with 429
and none failed. Refusals took 3 ms at the median and 81.8 ms at p95 against
the objective of 100 ms, so that margin is the thinnest one here; the
generator and the stack shared the machine.

Capacity run (local gateway, list only, 8 workers, load average 10.40 at the start): 61,330
requests in 20 s, 3,065 requests per second, p50 2.1 ms, p95 5.5 ms, p99 7.7 ms,
no failures.

The measured latencies are far below the objectives, by a factor of about 14
for list p95 and about 17 for search p95. That is expected: the objectives are
set from what users and timeouts need, not from the best case, and the
catalogue is small. They would only catch a large regression.

## Caveats

- **Small data.** The compose catalogue has 30 invented species and search uses
  the hashing embedder, not the real corpus or a model. A 1,025-species
  catalogue and a neural embedder will be slower; this run does not show by how much.
- **Short runs.** The paced run has 135 samples per path, so its p99 is
  within a few samples of its maximum and is not a stable estimate. Treat it as
  a smoke-level check, not a capacity plan.
- **One client, one machine.** The generator ran on the same host as the
  containers and competed with them for CPU. A single address cannot show how
  the gateway behaves with many clients at once.
- **Different setup for capacity.** The capacity run used a gateway process on
  the host (not in a container, no nginx), the fixture catalogue as upstream and
  search switched off. Do not compare it with the compose rows.
- **Container CPU.** `docker stats` was sampled once before and once after each
  run, not during it, so the figures in the result files are close to idle and
  say nothing about CPU under load. Peak container CPU was not measured.
- **Load averages are smoothed.** They show that the host was busy, not by how much.
- **Not measured:** the paths listed under "Not covered", written answers, a
  cold cache, and more than one client at a time.
