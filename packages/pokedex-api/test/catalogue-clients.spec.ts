import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { BASE, FakeUpstream } from './fake-upstream';
import { service, sse } from './search-stream.fixtures';

const CID = 'c0123456789abcde';
const info = {
  id: CID,
  name: 'gear',
  rows: 1,
  items: 1,
  skipped_rows: 0,
  columns: ['name'],
  mapping: { id: null, name: 'name', text: [], numeric: [], categorical: [] },
  inferred: true,
  errors: [],
  error_count: 0,
  build_ms: 1,
  limits: {
    max_bytes: 1000000,
    max_rows: 5000,
    max_columns: 40,
    max_catalogues: 4
  }
};
const CLIENT = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/;

/** A search service that records the owner header of every call. */
const recording =
  (owners: string[]): FetchLike =>
  async (_url, init) => {
    owners.push((init.headers as Record<string, string>)['x-catalogue-owner']);
    return { status: 200, json: async () => info, body: null };
  };

describe('/catalogues: one namespace per client, rate limits by real client IP', () => {
  let app: INestApplication;
  const start = async (fetch: FetchLike, env: Record<string, string> = {}) => {
    app = await createApp(
      loadConfig({
        POKEAPI_UPSTREAM_URL: BASE,
        SEARCH_SERVICE_URL: 'http://search.test',
        CORS_ORIGINS: 'http://app.test',
        CLIENT_ID_SECRET: 'test-secret',
        ...env
      }),
      new FakeUpstream(),
      fetch
    );
    await app.init();
  };
  const call = (
    method: 'GET' | 'POST' | 'OPTIONS',
    url: string,
    options: {
      payload?: unknown;
      headers?: Record<string, string>;
      ip?: string;
    } = {}
  ) =>
    inject(app.getHttpAdapter().getInstance(), {
      method,
      url,
      remoteAddress: options.ip ?? '127.0.0.1',
      headers: { 'content-type': 'application/json', ...options.headers },
      payload: options.payload === undefined ? undefined : JSON.stringify(options.payload)
    });
  const upload = (options: { headers?: Record<string, string>; ip?: string } = {}) =>
    call('POST', '/catalogues', {
      payload: { name: 'gear', content: 'name\nx\n' },
      ...options
    });
  afterEach(async () => app?.close());

  it('issues an opaque client id and sends the search service a namespace derived from it', async () => {
    const owners: string[] = [];
    await start(recording(owners));
    const res = await upload({ ip: '203.0.113.7' });
    expect(res.statusCode).toBe(201);
    const client = String(res.headers['x-pokedex-client']);
    expect(client).toMatch(CLIENT);
    expect(owners[0]).toMatch(/^[0-9a-f]{32}$/);
    // Opaque: neither the id nor the namespace carries the address.
    expect(client).not.toContain('203.0.113.7');
    expect(owners[0]).not.toBe(client);
  });

  it('keeps one namespace for one address without the header, so a client that ignores the id still works', async () => {
    const owners: string[] = [];
    await start(recording(owners));
    const first = await upload({ ip: '203.0.113.7' });
    await call('GET', `/catalogues/${CID}`, { ip: '203.0.113.7' });
    await call('POST', `/catalogues/${CID}/search`, {
      payload: { q: 'x' },
      ip: '203.0.113.7'
    });
    expect(new Set(owners).size).toBe(1);
    expect((await call('GET', `/catalogues/${CID}`, { ip: '203.0.113.7' })).headers['x-pokedex-client']).toBe(first.headers['x-pokedex-client']);
  });

  it('gives two clients two namespaces, so neither can read or evict the other', async () => {
    const owners: string[] = [];
    await start(recording(owners));
    await upload({ ip: '203.0.113.7' });
    await call('GET', `/catalogues/${CID}`, { ip: '198.51.100.9' });
    expect(owners[0]).not.toBe(owners[1]);
  });

  it('follows the id the client keeps, from any address', async () => {
    const owners: string[] = [];
    await start(recording(owners));
    const client = String((await upload({ ip: '203.0.113.7' })).headers['x-pokedex-client']);
    await call('GET', `/catalogues/${CID}`, {
      ip: '198.51.100.9',
      headers: { 'x-pokedex-client': client }
    });
    expect(owners[1]).toBe(owners[0]);
  });

  it('ignores an id it did not issue', async () => {
    const owners: string[] = [];
    await start(recording(owners));
    const client = String((await upload({ ip: '203.0.113.7' })).headers['x-pokedex-client']);
    const forged = `${'A'.repeat(22)}.${client.split('.')[1]}`;
    const res = await call('GET', `/catalogues/${CID}`, {
      ip: '198.51.100.9',
      headers: { 'x-pokedex-client': forged }
    });
    expect(res.headers['x-pokedex-client']).not.toBe(forged);
    expect(owners[1]).not.toBe(owners[0]);
    // A forged id falls back to the caller's own namespace, the same as sending none.
    await call('GET', `/catalogues/${CID}`, { ip: '198.51.100.9' });
    expect(owners[2]).toBe(owners[1]);
  });

  it("mints a fresh random id for each client that asks for a new one, even from one address", async () => {
    const owners: string[] = [];
    await start(recording(owners));
    const fresh = { 'x-pokedex-client': 'new' };
    const a = String((await upload({ ip: '203.0.113.7', headers: fresh })).headers['x-pokedex-client']);
    const b = String((await upload({ ip: '203.0.113.7', headers: fresh })).headers['x-pokedex-client']);
    const shared = String((await upload({ ip: '203.0.113.7' })).headers['x-pokedex-client']);
    expect(a).toMatch(CLIENT);
    expect(b).toMatch(CLIENT);
    // Two colleagues behind one NAT: two namespaces, neither the address's own.
    expect(new Set([a, b, shared]).size).toBe(3);
    expect(new Set(owners).size).toBe(3);
    // A minted id is signed like any other, so sending it back keeps its namespace.
    await call('GET', `/catalogues/${CID}`, { ip: '198.51.100.9', headers: { 'x-pokedex-client': a } });
    expect(owners[3]).toBe(owners[0]);
  });

  it('treats an id it did not sign like no id, never like a request for a new one', async () => {
    const owners: string[] = [];
    await start(recording(owners));
    const none = String((await upload({ ip: '203.0.113.7' })).headers['x-pokedex-client']);
    for (const sent of ['garbage', `${'A'.repeat(22)}.${'B'.repeat(22)}`, 'NEW']) {
      const res = await upload({ ip: '203.0.113.7', headers: { 'x-pokedex-client': sent } });
      expect(res.headers['x-pokedex-client']).toBe(none);
    }
    expect(new Set(owners).size).toBe(1);
  });

  it('keeps rate limits on the address, so new ids do not buy more uploads', async () => {
    await start(recording([]), { CATALOGUE_UPLOAD_LIMIT: '2' });
    const fresh = { 'x-pokedex-client': 'new' };
    expect((await upload({ headers: fresh })).statusCode).toBe(201);
    expect((await upload({ headers: fresh })).statusCode).toBe(201);
    expect((await upload({ headers: fresh })).statusCode).toBe(429);
  });

  it('sends the namespace on streamed catalogue searches too', async () => {
    const seen: { headers?: Record<string, string> } = {};
    await start(service([sse('final', { answer: null, answer_status: 'not-asked' })], seen));
    const res = await call('POST', `/catalogues/${CID}/search/stream`, {
      payload: { q: 'x' }
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-pokedex-client']).toMatch(CLIENT);
    expect(seen.headers?.['x-catalogue-owner']).toMatch(/^[0-9a-f]{32}$/);
  });

  it('lets the browser send and read the client id cross-origin', async () => {
    await start(recording([]));
    const preflight = await call('OPTIONS', '/catalogues', {
      headers: {
        origin: 'http://app.test',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-pokedex-client'
      }
    });
    expect(String(preflight.headers['access-control-allow-headers'])).toContain('x-pokedex-client');
    const res = await upload({ headers: { origin: 'http://app.test' } });
    expect(String(res.headers['access-control-expose-headers'])).toContain('x-pokedex-client');
  });

  it('behind one trusted proxy, gives every real client its own rate-limit bucket', async () => {
    await start(recording([]), { TRUST_PROXY_HOPS: '1', RATE_LIMIT: '2' });
    const as = (client: string) =>
      call('GET', '/api/v2/pokemon/fernlynx', {
        ip: '10.0.0.2',
        headers: { 'x-forwarded-for': client }
      });
    for (let i = 0; i < 2; i++) expect((await as('203.0.113.7')).statusCode).not.toBe(429);
    expect((await as('203.0.113.7')).statusCode).toBe(429);
    expect((await as('198.51.100.9')).statusCode).not.toBe(429);
  });

  it('ignores X-Forwarded-For unless a proxy is trusted, so a client cannot pick its own bucket', async () => {
    await start(recording([]), { RATE_LIMIT: '2' });
    const as = (client: string) =>
      call('GET', '/api/v2/pokemon/fernlynx', {
        ip: '203.0.113.7',
        headers: { 'x-forwarded-for': client }
      });
    await as('1.1.1.1');
    await as('2.2.2.2');
    expect((await as('3.3.3.3')).statusCode).toBe(429);
  });

  it('keys the catalogue namespace on the real client behind the proxy', async () => {
    const owners: string[] = [];
    await start(recording(owners), { TRUST_PROXY_HOPS: '1' });
    await upload({
      ip: '10.0.0.2',
      headers: { 'x-forwarded-for': '203.0.113.7' }
    });
    await upload({
      ip: '10.0.0.2',
      headers: { 'x-forwarded-for': '198.51.100.9' }
    });
    expect(owners[0]).not.toBe(owners[1]);
  });

  it('gives uploads a tighter limit of their own', async () => {
    await start(recording([]), { CATALOGUE_UPLOAD_LIMIT: '2' });
    expect((await upload()).statusCode).toBe(201);
    expect((await upload()).statusCode).toBe(201);
    const limited = await upload();
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after-upload']).toBeDefined();
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    // Reading and searching held catalogues still works.
    expect((await call('GET', `/catalogues/${CID}`)).statusCode).toBe(200);
  });

  it('defaults to 10 uploads a minute per client', async () => {
    await start(recording([]));
    expect((await upload()).headers['x-ratelimit-limit-upload']).toBe('10');
  });
});
