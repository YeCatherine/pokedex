# ADR 0011: Catalogues and rate limits per client, without accounts

Status: accepted, 2026-12-20; updated 2026-12-21 (fresh ids on request,
web app stores the id, Ops limit 120)

## Context

"Bring your own catalogue" (ADR 0009) held every upload in one 8-slot LRU
in the search service, under an id that was a hash of the file. Behind the
compose nginx, the API saw every browser as the proxy's address, so the
120-requests-a-minute rate limit was one bucket for the whole site. So:

- one person uploading 8 files evicted everyone else's catalogue;
- anyone who uploaded the same file reached the same catalogue, and anyone
  holding an id could read it;
- one heavy user could spend the site's whole request budget, and an
  upload (up to 1 MB indexed) cost the same as one search.

The product has no sign-in, and adding accounts for a demo feature is out
of scope. The catalogues live only in memory and are gone on restart.

## Options

1. Accounts: real users own catalogues. Right in the end, far too big now.
2. A session cookie. Same-origin in compose, but in `pnpm dev` the web app
   (localhost:5201) and the API (127.0.0.1:5204) are different sites, so a
   cookie needs `SameSite=None; Secure` and credentialed CORS.
3. An opaque client id issued by the API in a header, with the caller's
   address as the fallback, and the address read correctly behind the proxy.

## Decision

Option 3.

- **Real client address.** `TRUST_PROXY_HOPS` sets Express `trust proxy`
  to the number of proxies in front. The API's own default is 0, so a
  client that connects directly cannot choose its own address; the compose
  file defaults it to 1 for its nginx, which appends `X-Forwarded-For`. The
  rate limits, the GraphQL read budget and the address fallback for the
  client id all use that address.
- **Client id.** `X-Pokedex-Client: <base>.<mac>`, sent on every
  `/catalogues` response. `mac` signs `base` with `CLIENT_ID_SECRET`
  (random per process if unset), so ids cannot be minted or guessed without
  the secret. Which id a request gets:
  - it sent a valid id: that id, from any address;
  - it sent `new` (a client that can store an id and holds none): a fresh
    id whose `base` is 16 random bytes, so two browsers behind one NAT get
    two namespaces;
  - anything else (no header, or an id this server did not sign, which is
    treated exactly like none and never like `new`): its address's id,
    whose `base` is an HMAC of the address and does not reveal it. curl,
    scripts and the mobile app keep working with one namespace per address.

  The web app (`packages/pokedex/src/features/catalogue/clientId.ts`) sends
  `new` until it holds an id, then stores the id in `localStorage` and
  sends it on every `/catalogues` request.
- **Rate limits stay per address,** not per id: a client that asks for a
  new id on every request gets a new namespace each time, but no more
  uploads or requests.
- **Namespaces.** The API sends the search service a hash of the id in
  `x-catalogue-owner`; the service files each catalogue under it, mixes it
  into the catalogue id, and answers 404 to any other namespace. A client
  holds at most 4 catalogues (its next upload drops its own oldest); the
  process holds 16, and when full drops the oldest catalogue of the client
  holding the most, so a heavy uploader loses its own work first. The
  store is locked across FastAPI's worker threads.
- **Limits.** Uploads get their own bucket, `CATALOGUE_UPLOAD_LIMIT` (10 a
  minute per client), on top of the shared `RATE_LIMIT`. `GET /ops/summary`
  stays outside the shared budget but has its own `OPS_RATE_LIMIT` (120 a
  minute, so three tabs polling every 5 s from one address stay under it),
  shares one read of the search summary for `OPS_SEARCH_CACHE_MS` (1.5 s),
  and can be closed with `OPS_TOKEN`. Every throttled 429 carries the
  standard `Retry-After` as well as the bucket's `Retry-After-<name>`.

## Trade-offs

- Gains: one user can no longer read, guess or evict another user's
  catalogue by uploading within their share, or spend another user's rate
  limit; no cookies and no CORS credentials. Two browsers behind one NAT
  get separate namespaces.
- Costs: people behind one address (an office NAT, a carrier-grade NAT)
  still share the rate-limit buckets, and header-less clients there share
  one namespace. A browser whose storage is cleared, or refused, gets a new
  id and loses sight of its earlier catalogues (they age out of the store).
  Restarting the API with a random secret changes every id (the search
  service's in-memory catalogues are lost on its own restart anyway).

## What is left

- An actor with many addresses can still fill the 16-slot pool and push out
  other clients' oldest catalogues; the per-address upload limit only slows
  this. Accounts, or a per-id quota on persistent storage, close it.
- `TRUST_PROXY_HOPS` must equal the proxies in front of the API. Compose
  defaults it to 1 (its nginx). Put Cloudflare or another load balancer in
  front of that nginx and there are 2 hops: left at 1, the API keys every
  limit on the edge's address, so many users share a few buckets. Set 2
  only if the origin accepts traffic from that edge alone (firewall it to
  the edge's ranges); otherwise a client that reaches nginx directly can
  pick its own address with a forged `X-Forwarded-For`.
- Set `CLIENT_ID_SECRET` in a deploy that restarts. Without it every
  stored id stops being valid on restart; the API treats it like no id and
  answers with the address's id, which the web app then stores and keeps,
  so browsers behind one NAT share a namespace again until their storage
  is cleared.
- Rate-limit counters and catalogues are per process: more than one API or
  search replica needs a shared store (Redis) and sticky routing.
- The search service trusts `x-catalogue-owner`; it must stay reachable
  only from the API (it is, in compose: no published port).

## Implemented in

- `packages/pokedex-api/src/catalogues/client-id.ts` (`ClientIds`), `catalogues.controller.ts`, `catalogue.client.ts`
- `packages/pokedex-api/src/app.module.ts` (named throttlers `default`, `ops`, `upload`), `create-app.ts` (`trust proxy`, CORS), `config.ts`
- `packages/pokedex-api/test/catalogue-clients.spec.ts`, `test/ops.spec.ts`
- `services/search/src/pokedex_search/catalogues/store.py` (`CatalogueStore`), `app.py` (`x-catalogue-owner`)
- `services/search/tests/test_catalogue_store.py`, `test_catalogues.py`
