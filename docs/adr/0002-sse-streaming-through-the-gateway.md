# ADR 0002: Stream answers as server-sent events, relayed by the API gateway

Status: accepted, 2026-12-20

## Context

A local model writes an answer in 0.3 to several seconds. Waiting for the
whole answer leaves the page empty; the matches are ready in milliseconds.
Browsers may reach only the API gateway (one origin, see
[ADR 0007](0007-one-graphql-gateway.md)), and stopping a question must stop
the model, not only hide its text.

## Options

1. One GraphQL response with the finished answer (what `search` returns).
2. GraphQL subscriptions over WebSockets.
3. Server-sent events over a `POST`, produced by the search service and
   piped through the gateway.

## Decision

Option 3. `POST /search/stream` (and later `/agent/stream`,
`/catalogues/:id/search/stream`) answer with `text/event-stream`: `hits`
first, then `delta` draft text, then `final` with the checked answer. The
search runs before the stream opens, so a bad query still gets a 4xx.
pokedex-api validates the body, forwards `traceparent`, relays events and
aborts the upstream request when the browser disconnects. The client state
machine lives in `@pokedex/core`, so web (`fetch`) and Expo (`expo/fetch`)
share it.

## Trade-offs

- Gains: matches on screen in 36–122 ms and first draft words in
  103–233 ms (local qwen3:1.7b, warm, 3 runs); Stop closes the generator
  and the request to the model server. Plain HTTP: no socket server,
  proxies need only `x-accel-buffering: no`.
- Costs: the stream endpoints are REST beside GraphQL, so they carry their
  own validation and limits. A draft is shown before the grounding check
  ([ADR 0003](0003-grounding-check-and-facts-fallback.md)); it is labelled a
  draft and replaced by the checked answer. Streams have their own time
  limit in the gateway.

## Consequences

Every new streamed feature uses the same framing and the same relay
helper. The non-streamed GraphQL `search` stays for clients that do not
need drafts.

## Implemented in

- `services/search/src/pokedex_search/app.py` (`/search/stream`, `/agent/stream`, `/catalogues/{id}/search/stream`); `services/search/tests/test_stream.py`
- `services/search/src/pokedex_search/gateway/stream_json.py`
- `packages/pokedex-api/src/search/search-stream.controller.ts`, `search.client.ts`, `trace-context.ts`
- `packages/pokedex-api/src/agent/agent.controller.ts`, `packages/pokedex-api/src/catalogues/catalogues.controller.ts`
- `packages/pokedex-core/src/askStream.ts`, `agentStream.ts` (with tests)
