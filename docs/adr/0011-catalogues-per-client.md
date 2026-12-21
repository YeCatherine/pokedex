# ADR 0011: Catalogues and rate limits per client, without accounts

Status: accepted, 2026-12-20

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
  to the number of proxies in front (1 behind the compose nginx, which
  appends `X-Forwarded-For`; 0 by default, so a client that connects
  directly cannot choose its own address). The rate limit, the GraphQL read
  budget and the client id all use that address.
- **Client id.** `X-Pokedex-Client: <base>.<mac>`, sent on every
  `/catalogues` response. `base` is an HMAC of the address, `mac` signs
  `base`, both with `CLIENT_ID_SECRET` (random per process if unset). A
  request that sends back a valid id keeps it from any address; one with
  none, or with an id this server did not sign, gets its address's id. So
  the current web app works unchanged (one namespace per address), and a
  client that stores the id keeps its catalogues across networks. Ids
  cannot be minted or guessed without the secret and do not reveal the
  address.
- **Namespaces.** The API sends the search service a hash of the id in
  `x-catalogue-owner`; the service files each catalogue under it, mixes it
  into the catalogue id, and answers 404 to any other namespace. A client
  holds at most 4 catalogues (its next upload drops its own oldest); the
  process holds 16, and when full drops the oldest catalogue of the client
  holding the most, so a heavy uploader loses its own work first. The
  store is locked across FastAPI's worker threads.
- **Limits.** Uploads get their own bucket, `CATALOGUE_UPLOAD_LIMIT` (10 a
  minute per client), on top of the shared `RATE_LIMIT`. `GET /ops/summary`
  stays outside the shared budget but has its own `OPS_RATE_LIMIT` (30 a
  minute), shares one read of the search summary for 1.5 s, and can be
  closed with `OPS_TOKEN`.

## Trade-offs

- Gains: one user can no longer read, guess or evict another user's
  catalogue by uploading within their share, or spend another user's rate
  limit; no cookies, no CORS credentials, no web change needed.
- Costs: people behind one address (an office NAT, a carrier-grade NAT)
  share a namespace and a bucket until their browser sends the id back.
  Restarting the API with a random secret changes every id (the search
  service's in-memory catalogues are lost on its own restart anyway).

## What is left

- An actor with many addresses can still fill the 16-slot pool and push out
  other clients' oldest catalogues; the per-address upload limit only slows
  this. Accounts, or a per-id quota on persistent storage, close it.
- The web app does not store and resend `X-Pokedex-Client` yet; until it
  does, isolation is per address, not per browser.
- `TRUST_PROXY_HOPS=1` and `CLIENT_ID_SECRET` must be set in the compose
  deploy for the proxy case; with 0 every browser behind nginx is one client.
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
