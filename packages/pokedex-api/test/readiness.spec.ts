import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { BASE, FakeUpstream } from './fake-upstream';

describe('GET /health/ready', () => {
  let app: INestApplication | undefined;
  afterEach(async () => app?.close());

  const ready = async (env: Record<string, string>, fetchFn: FetchLike) => {
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, ...env }), new FakeUpstream(), fetchFn);
    await app.init();
    const res = await inject(app.getHttpAdapter().getInstance(), {
      method: 'GET',
      url: '/health/ready'
    });
    return {
      status: res.statusCode,
      cache: res.headers['cache-control'],
      body: res.json()
    };
  };

  it('is ok with no services configured, and says they are off', async () => {
    const fetchFn: FetchLike = async () => {
      throw new Error('must not be called');
    };
    const res = await ready({}, fetchFn);
    expect(res.status).toBe(200);
    expect(res.cache).toBe('no-store');
    expect(res.body).toEqual({
      status: 'ok',
      dependencies: {
        search: { configured: false, ok: false, latencyMs: null },
        drops: { configured: false, ok: false, latencyMs: null }
      }
    });
  });

  it('probes each configured service at /health and reports a failing one as degraded', async () => {
    const called: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      called.push(url);
      if (url.startsWith('http://search.test')) return { status: 200, json: async () => ({ status: 'ok' }) };
      throw new Error('connection refused');
    };
    const res = await ready(
      {
        SEARCH_SERVICE_URL: 'http://search.test/',
        DROPS_SERVICE_URL: 'http://drops.test'
      },
      fetchFn
    );
    expect(called.sort()).toEqual(['http://drops.test/health', 'http://search.test/health']);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('degraded');
    expect(res.body.dependencies.search).toMatchObject({
      configured: true,
      ok: true
    });
    expect(res.body.dependencies.drops).toEqual({
      configured: true,
      ok: false,
      latencyMs: null,
      error: 'unreachable'
    });
  });

  it('treats a non-200 answer as not ready', async () => {
    const fetchFn: FetchLike = async () => ({
      status: 503,
      json: async () => ({})
    });
    const res = await ready({ SEARCH_SERVICE_URL: 'http://search.test' }, fetchFn);
    expect(res.body).toMatchObject({
      status: 'degraded',
      dependencies: { search: { ok: false, error: 'answered 503' } }
    });
  });
});
