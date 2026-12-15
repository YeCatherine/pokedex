import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import { BASE, bodies, FakeUpstream, withAllFixtures } from './fake-upstream';

/**
 * Requests are injected straight into the HTTP handler (light-my-request), so
 * the tests never open a socket or depend on free ports.
 */
const client = (app: INestApplication) => {
  const handler = app.getHttpAdapter().getInstance();
  const call = async (path: string, headers: Record<string, string> = {}, remoteAddress = '127.0.0.1') => {
    const res = await inject(handler, { method: 'GET', url: path, headers, remoteAddress });
    const body = res.headers['content-type']?.toString().includes('json') ? res.json() : res.payload;
    return { status: res.statusCode, headers: res.headers, body };
  };
  return { get: call };
};

/**
 * Contract tests: the adapter exposes the PokeAPI v2 routes and shapes the
 * Pokédex app consumes, with the upstream replaced by an in-memory fake
 * (no network access).
 */
describe('pokedex-api HTTP contract', () => {
  let app: INestApplication;
  let fake: FakeUpstream;

  const start = async (env: Record<string, string> = {}) => {
    fake = withAllFixtures(new FakeUpstream());
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, ...env }), fake);
    await app.init();
    return client(app);
  };

  afterEach(async () => {
    await app?.close();
  });

  it.each([
    ['/api/v2/pokemon/fernlynx', bodies.pokemon],
    ['/api/v2/pokemon/1', bodies.pokemon],
    ['/api/v2/pokemon-species/fernlynx', bodies.species],
    ['/api/v2/pokemon-species?limit=1200', bodies.speciesList],
    ['/api/v2/move/leaf-pounce', bodies.move],
    ['/api/v2/evolution-chain/1', bodies.evolutionChain],
    ['/api/v2/language', bodies.languages]
  ])('GET %s returns the PokeAPI-shaped body', async (path, body) => {
    const api = await start();
    const res = await api.get(path);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(body);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
  });

  it('marks a stale answer so caches do not keep it as fresh', async () => {
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const api = await start({ CACHE_TTL_MS: '1000', CACHE_STALE_IF_ERROR_MS: '60000' });
      await api.get('/api/v2/pokemon/fernlynx');
      now += 7000;
      fake.on('pokemon/fernlynx', () => ({ status: 503, data: 'down' }));
      const res = await api.get('/api/v2/pokemon/fernlynx');
      expect(res.status).toBe(200);
      expect(res.body).toEqual(bodies.pokemon);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['x-cache']).toBe('stale');
      expect(res.headers.age).toBe('7');
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('normalises names to lower case before calling upstream', async () => {
    const api = await start();
    expect((await api.get('/api/v2/pokemon/FernLynx')).status).toBe(200);
    expect(fake.calls).toEqual([`${BASE}pokemon/fernlynx`]);
  });

  it.each(['/api/v2/pokemon/fern%20lynx', '/api/v2/pokemon/..%2Fsecret', '/api/v2/pokemon-species?limit=0', '/api/v2/pokemon-species?limit=abc', '/api/v2/evolution-chain/x'])(
    'rejects invalid input %s with 400 without calling upstream',
    async (path) => {
      const api = await start();
      expect((await api.get(path)).status).toBe(400);
      expect(fake.calls).toEqual([]);
    }
  );

  it('never marks error responses as cacheable', async () => {
    const api = await start({ RATE_LIMIT: '1' });
    const invalid = await api.get('/api/v2/pokemon/fern%20lynx');
    expect([invalid.status, invalid.headers['cache-control']]).toEqual([400, 'no-store']);
    const limited = await api.get('/api/v2/pokemon/1');
    expect([limited.status, limited.headers['cache-control']]).toEqual([429, 'no-store']);
    expect(limited.body).toEqual({ statusCode: 429, message: 'ThrottlerException: Too Many Requests' });
    expect(limited.headers['retry-after']).toBeDefined();
  });

  it('answers unknown routes with a JSON 404 that is never cached', async () => {
    const api = await start();
    const res = await api.get('/api/v2/nope');
    expect([res.status, res.headers['cache-control']]).toEqual([404, 'no-store']);
    expect(res.body).toEqual({ statusCode: 404, message: 'Cannot GET /api/v2/nope', error: 'Not Found' });
  });

  it('answers unexpected failures with a generic 500 that is never cached', async () => {
    const api = await start();
    fake.on('pokemon/broken', () => ({
      get status(): number {
        throw new Error('secret internal detail');
      },
      data: null
    }));
    const res = await api.get('/api/v2/pokemon/broken');
    expect([res.status, res.headers['cache-control']]).toEqual([500, 'no-store']);
    expect(res.body).toEqual({ statusCode: 500, message: 'Internal server error' });
  });

  it('maps an unknown resource to a 404 problem body', async () => {
    const api = await start();
    const res = await api.get('/api/v2/pokemon/no-such-creature');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ statusCode: 404, error: 'not_found', message: 'No pokemon at pokemon/no-such-creature' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('maps a malformed upstream body to 502', async () => {
    const api = await start();
    fake.on('pokemon/broken', { id: 'one', name: 7 });
    const res = await api.get('/api/v2/pokemon/broken');
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('malformed');
  });

  it('maps an upstream timeout to 504', async () => {
    const api = await start({ UPSTREAM_TIMEOUT_MS: '20' });
    const { UpstreamTimeoutError } = await import('../src/upstream/upstream-http');
    fake.on('pokemon/slow', () => {
      throw new UpstreamTimeoutError(`${BASE}pokemon/slow`, 20);
    });
    const res = await api.get('/api/v2/pokemon/slow');
    expect(res.status).toBe(504);
    expect(res.body.error).toBe('timeout');
  });

  it('passes upstream rate limiting through as 503 with Retry-After', async () => {
    const api = await start();
    fake.on('pokemon/busy', () => ({ status: 429, data: 'Too Many Requests', retryAfter: '30' }));
    const res = await api.get('/api/v2/pokemon/busy');
    expect(res.status).toBe(503);
    expect(res.headers['retry-after']).toBe('30');
    expect(res.body.error).toBe('rate_limited');
  });

  it('counts one budget per client across routes', async () => {
    const api = await start({ RATE_LIMIT: '3', RATE_LIMIT_WINDOW_MS: '60000' });
    expect((await api.get('/api/v2/pokemon/1')).status).toBe(200);
    expect((await api.get('/api/v2/language')).status).toBe(200);
    expect((await api.get('/api/v2/move/leaf-pounce')).status).toBe(200);
    expect((await api.get('/api/v2/pokemon-species/fernlynx')).status).toBe(429);
  });

  it('rate limits each client and leaves /health unthrottled', async () => {
    const api = await start({ RATE_LIMIT: '3', RATE_LIMIT_WINDOW_MS: '60000' });
    for (let i = 0; i < 3; i += 1) expect((await api.get('/api/v2/pokemon/1')).status).toBe(200);
    const limited = await api.get('/api/v2/pokemon/1');
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    for (let i = 0; i < 5; i += 1) {
      const health = await api.get('/health');
      expect([health.status, health.body]).toEqual([200, { status: 'ok' }]);
    }
    expect(fake.calls).toHaveLength(1); // the three allowed requests: one upstream call, two cache hits
  });

  it('keeps a separate budget for each client address', async () => {
    const api = await start({ RATE_LIMIT: '2', RATE_LIMIT_WINDOW_MS: '60000' });
    const first = '10.0.0.1';
    const second = '10.0.0.2';
    expect((await api.get('/api/v2/pokemon/1', {}, first)).status).toBe(200);
    expect((await api.get('/api/v2/language', {}, first)).status).toBe(200);
    expect((await api.get('/api/v2/pokemon/1', {}, first)).status).toBe(429);
    const other = await api.get('/api/v2/pokemon/1', {}, second);
    expect([other.status, other.headers['x-ratelimit-remaining']]).toEqual([200, '1']);
    expect((await api.get('/api/v2/language', {}, second)).status).toBe(200);
    expect((await api.get('/api/v2/language', {}, second)).status).toBe(429);
  });

  it('answers the CORS preflight of a browser GraphQL POST for configured origins only', async () => {
    await start({ CORS_ORIGINS: 'http://127.0.0.1:5207' });
    const handler = app.getHttpAdapter().getInstance();
    const preflight = (origin: string) =>
      inject(handler, {
        method: 'OPTIONS',
        url: '/graphql',
        headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' }
      });
    const allowed = await preflight('http://127.0.0.1:5207');
    expect(allowed.statusCode).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5207');
    expect(String(allowed.headers['access-control-allow-methods']).split(',')).toContain('POST');
    expect(String(allowed.headers['access-control-allow-headers']).toLowerCase()).toContain('content-type');
    const other = await preflight('http://evil.test');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sends CORS headers only for configured origins', async () => {
    const api = await start({ CORS_ORIGINS: 'http://127.0.0.1:5207' });
    const allowed = await api.get('/api/v2/language', { origin: 'http://127.0.0.1:5207' });
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5207');
    const other = await api.get('/api/v2/language', { origin: 'http://evil.test' });
    expect(other.status).toBe(200);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});
