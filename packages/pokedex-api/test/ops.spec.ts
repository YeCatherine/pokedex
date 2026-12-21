import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { percentile, routeOf } from '../src/ops/ops-metrics';
import { BASE, FakeUpstream, withAllFixtures } from './fake-upstream';

/** What services/search answers on GET /metrics/summary (snake_case). */
const serviceSummary = {
  window: { capacity: 500, size: 3, total_seen: 3, oldest_age_s: 4.2 },
  requests: { total: 3, by_route: { search: 1, stream: 2 } },
  answers: {
    total: 3,
    by_source: { facts: 1, model: 2 },
    by_status: { ok: 2, ungrounded: 1 },
    model_asked: 3,
    fallbacks: 1,
    fallback_rate: 0.3333,
    grounded_rate: 0.6667
  },
  errors: { count: 0, rate: 0, by_kind: {} },
  latency_ms: {
    retrieval: { count: 3, p50: 2.1, p95: 3.4 },
    first_token: { count: 2, p50: 410.5, p95: 980.2 },
    answer: { count: 3, p50: 600, p95: 1200 },
    total: { count: 3, p50: 612, p95: 1210 }
  },
  tokens: { input: 630, output: 93, per_request: 241 },
  cost_usd: { total: 0, per_request: 0, unpriced_requests: 0 },
  models: [{ provider: 'ollama', model: 'qwen3:1.7b', calls: 3 }]
};

const hang: FetchLike = (_url, init) =>
  new Promise((_, reject) =>
    (init.signal as unknown as { addEventListener(type: string, listener: () => void): void }).addEventListener('abort', () =>
      reject(new Error('aborted'))
    )
  );

describe('GET /ops/summary', () => {
  let app: INestApplication;
  let fake: FakeUpstream;
  afterEach(async () => app?.close());

  const start = async (env: Record<string, string> = {}, fetchFn?: FetchLike) => {
    fake = withAllFixtures(new FakeUpstream());
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, ...env }), fake, fetchFn);
    await app.init();
  };
  const call = async (method: 'GET' | 'POST', url: string, payload?: unknown) => {
    const res = await inject(app.getHttpAdapter().getInstance(), {
      method,
      url,
      headers: payload === undefined ? {} : { 'content-type': 'application/json' },
      payload: payload === undefined ? undefined : JSON.stringify(payload)
    });
    return { status: res.statusCode, headers: res.headers, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.payload };
  };
  const summary = async () => {
    const res = await call('GET', '/ops/summary');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    return res.body;
  };

  it('computes nearest-rank percentiles', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile([], 50)).toBeNull();
  });

  it('names the part of the API each path belongs to, agent traffic included', () => {
    expect(routeOf('/agent/stream')).toBe('agent');
    expect(routeOf('/search/stream')).toBe('search');
    expect(routeOf('/catalogues/c0123456789abcde/search')).toBe('catalogues');
    expect(routeOf('/api/v2/pokemon/pikachu')).toBe('rest');
    expect(routeOf('/graphql')).toBe('graphql');
    expect(routeOf('/health')).toBeNull();
    expect(routeOf('/ops/summary')).toBeNull();
    expect(routeOf('/nope')).toBe('other');
  });

  it('starts empty, with rates null rather than zero, and says search is not configured', async () => {
    await start();
    const body = await summary();
    expect(body.api.requests).toEqual({ total: 0, byRoute: {}, byStatus: {} });
    expect(body.api.cache).toEqual({ hits: 0, misses: 0, stale: 0, hitRate: null });
    expect(body.api.latencyMs.all).toEqual({ count: 0, p50: null, p95: null });
    expect(body.search).toEqual({ status: 'not-configured', summary: null });
    expect(typeof body.generatedAt).toBe('string');
  });

  it('counts requests by route and status, cache hits and latency, but not health or ops polls', async () => {
    await start();
    await call('GET', '/api/v2/pokemon/fernlynx');
    await call('GET', '/api/v2/pokemon/fernlynx');
    await call('GET', '/api/v2/pokemon/nobody');
    await call('GET', '/health');
    await call('GET', '/ops/summary');
    const body = await summary();
    expect(body.api.requests).toEqual({ total: 3, byRoute: { rest: 3 }, byStatus: { '2xx': 2, '4xx': 1 } });
    // fernlynx: one upstream read, then one cache hit; nobody: a miss that the upstream answered 404.
    expect(body.api.cache).toEqual({ hits: 1, misses: 2, stale: 0, hitRate: 0.3333 });
    expect(body.api.upstreamErrors).toEqual({ total: 0, byKind: {} });
    expect(body.api.latencyMs.all.count).toBe(3);
    expect(body.api.latencyMs.all.p50).toBeGreaterThanOrEqual(0);
    expect(body.api.latencyMs.byRoute.rest.count).toBe(3);
  });

  it('counts rate-limit rejections and upstream failures by kind', async () => {
    await start({ RATE_LIMIT: '3', RATE_LIMIT_WINDOW_MS: '60000', CACHE_TTL_MS: '0' });
    fake.on('pokemon/broken', () => ({ status: 503, data: 'down' }));
    await call('GET', '/api/v2/pokemon/broken');
    await call('GET', '/api/v2/pokemon/fernlynx');
    await call('GET', '/api/v2/pokemon/fernlynx');
    expect((await call('GET', '/api/v2/pokemon/fernlynx')).status).toBe(429);
    const body = await summary();
    expect(body.api.rateLimited).toBe(1);
    expect(body.api.upstreamErrors).toEqual({ total: 1, byKind: { unavailable: 1 } });
    expect(body.api.requests.byStatus).toEqual({ '2xx': 2, '4xx': 1, '5xx': 1 });
  });

  it('counts search timeouts and unreachable search separately', async () => {
    await start({ SEARCH_SERVICE_URL: 'http://search.test', SEARCH_TIMEOUT_MS: '20' }, async (url, init) => {
      if (url.endsWith('/metrics/summary')) throw new Error('ECONNREFUSED');
      return hang(url, init);
    });
    const query = { query: 'query($q: String!) { search(q: $q, first: 3) { traceId } }', variables: { q: 'ghost' } };
    await call('POST', '/graphql', query);
    expect((await call('POST', '/search/stream', { q: 'ghost' })).status).toBe(503);
    const body = await summary();
    expect(body.api.search).toEqual({ timeouts: 2, unavailable: 0 });
    expect(body.api.requests.byRoute).toEqual({ graphql: 1, search: 1 });
    // The service's own summary could not be read: the API's counters still are.
    expect(body.search).toEqual({ status: 'unavailable', summary: null });
  });

  it('counts catalogue requests and search failures behind them', async () => {
    await start({ SEARCH_SERVICE_URL: 'http://search.test' }, async (url) => {
      if (url.endsWith('/metrics/summary')) return { status: 200, json: async () => serviceSummary };
      throw new Error('ECONNREFUSED');
    });
    expect((await call('POST', '/catalogues/c0123456789abcde/search', { q: 'tents' })).status).toBe(503);
    const body = await summary();
    expect(body.api.requests.byRoute).toEqual({ catalogues: 1 });
    expect(body.api.search).toEqual({ timeouts: 0, unavailable: 1 });
  });

  it('merges the search service summary in camelCase', async () => {
    const seen: string[] = [];
    await start({ SEARCH_SERVICE_URL: 'http://search.test' }, async (url, init) => {
      seen.push(`${init.method} ${url}`);
      return { status: 200, json: async () => serviceSummary };
    });
    const body = await summary();
    expect(seen).toEqual(['GET http://search.test/metrics/summary']);
    expect(body.search.status).toBe('ok');
    expect(body.search.summary).toEqual({
      window: { capacity: 500, size: 3, totalSeen: 3, oldestAgeS: 4.2 },
      requests: { total: 3, byRoute: { search: 1, stream: 2 } },
      answers: {
        total: 3,
        bySource: { facts: 1, model: 2 },
        byStatus: { ok: 2, ungrounded: 1 },
        modelAsked: 3,
        fallbacks: 1,
        fallbackRate: 0.3333,
        groundedRate: 0.6667
      },
      errors: { count: 0, rate: 0, byKind: {} },
      latencyMs: {
        retrieval: { count: 3, p50: 2.1, p95: 3.4 },
        firstToken: { count: 2, p50: 410.5, p95: 980.2 },
        answer: { count: 3, p50: 600, p95: 1200 },
        total: { count: 3, p50: 612, p95: 1210 }
      },
      tokens: { input: 630, output: 93, perRequest: 241 },
      costUsd: { total: 0, perRequest: 0, unpricedRequests: 0 },
      models: [{ provider: 'ollama', model: 'qwen3:1.7b', calls: 3 }]
    });
  });

  it('does not spend the client budget, so an open Ops page never uses it up', async () => {
    await start({ RATE_LIMIT: '1', RATE_LIMIT_WINDOW_MS: '60000' });
    for (let i = 0; i < 3; i++) expect((await call('GET', '/ops/summary')).status).toBe(200);
    expect((await call('GET', '/api/v2/pokemon/fernlynx')).status).toBe(200);
  });

  it('lets three tabs polling every 5 s from one address stay under the default limit', async () => {
    await start();
    // useOpsSummary polls every 5 s: 12 a minute per tab, plus a few Refresh now presses.
    const TABS = 3;
    const perMinute = TABS * (60 / 5) + TABS * 2;
    for (let i = 0; i < perMinute; i++) expect((await call('GET', '/ops/summary')).status).toBe(200);
    const last = await call('GET', '/ops/summary');
    expect(last.headers['x-ratelimit-limit-ops']).toBe('120');
    expect(Number(last.headers['x-ratelimit-remaining-ops'])).toBeGreaterThan(0);
  });

  it('has a light rate limit of its own, so a loop on it cannot load the search service', async () => {
    await start({ OPS_RATE_LIMIT: '3' });
    for (let i = 0; i < 3; i++) expect((await call('GET', '/ops/summary')).status).toBe(200);
    const limited = await call('GET', '/ops/summary');
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after-ops']).toBeDefined();
    // The standard header too, so a polling page can back off without knowing the bucket's name.
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    // The rest of the API still answers: the Ops limit is its own bucket.
    expect((await call('GET', '/api/v2/pokemon/fernlynx')).status).toBe(200);
  });

  it('defaults to 120 Ops summaries a minute per client', async () => {
    await start();
    const res = await call('GET', '/ops/summary');
    expect(res.headers['x-ratelimit-limit-ops']).toBe('120');
  });

  it('reads the search service summary at most once per cache window', async () => {
    let reads = 0;
    await start({ SEARCH_SERVICE_URL: 'http://search.test', OPS_SEARCH_CACHE_MS: '60000' }, async () => {
      reads += 1;
      return { status: 200, json: async () => serviceSummary };
    });
    const bodies = await Promise.all([summary(), summary()]);
    await summary();
    expect(reads).toBe(1);
    for (const body of bodies) expect(body.search.status).toBe('ok');
  });

  it('reads the search service summary again once the cache window is over', async () => {
    let reads = 0;
    await start({ SEARCH_SERVICE_URL: 'http://search.test', OPS_SEARCH_CACHE_MS: '1' }, async () => {
      reads += 1;
      return { status: 200, json: async () => serviceSummary };
    });
    await summary();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await summary();
    expect(reads).toBe(2);
  });

  it('asks for the Ops token when OPS_TOKEN is set', async () => {
    await start({ OPS_TOKEN: 'correct-horse-battery-staple' });
    const none = await call('GET', '/ops/summary');
    expect(none.status).toBe(401);
    expect(none.body).toEqual({ code: 'unauthorized', message: 'The Ops summary needs its token (Authorization: Bearer <OPS_TOKEN>).' });
    const wrong = await inject(app.getHttpAdapter().getInstance(), {
      method: 'GET',
      url: '/ops/summary',
      headers: { authorization: 'Bearer wrong' }
    });
    expect(wrong.statusCode).toBe(401);
    const right = await inject(app.getHttpAdapter().getInstance(), {
      method: 'GET',
      url: '/ops/summary',
      headers: { authorization: 'Bearer correct-horse-battery-staple' }
    });
    expect(right.statusCode).toBe(200);
  });
});
