import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { BASE, FakeUpstream } from './fake-upstream';

import { TRACE, hits, service, sse } from './search-stream.fixtures';

const events = (payload: string) =>
  payload
    .trim()
    .split('\n\n')
    .map((block) => {
      const [e, d] = block.split('\n');
      return { event: e.slice('event: '.length), data: JSON.parse(d.slice('data: '.length)) };
    });

describe('POST /search/stream (server-sent events from the search service)', () => {
  let app: INestApplication;
  const start = async (fetch: FetchLike) => {
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, SEARCH_SERVICE_URL: 'http://search.test' }), new FakeUpstream(), fetch);
    await app.init();
  };
  const post = (payload: unknown, headers: Record<string, string> = {}) =>
    inject(app.getHttpAdapter().getInstance(), {
      method: 'POST',
      url: '/search/stream',
      headers: { 'content-type': 'application/json', ...headers },
      payload: JSON.stringify(payload)
    });

  afterEach(async () => app?.close());

  it('relays hits, the draft and the checked answer in the API shape, in one trace', async () => {
    const seen: { headers?: Record<string, string>; body?: unknown } = {};
    const final = { answer: { text: 'tidewhisk is fast (90).', cited: ['tidewhisk'], source: 'model', provider: 'ollama', model: 'qwen3:1.7b', input_tokens: 210, output_tokens: 31, latency_ms: 480 }, answer_status: 'ok' };
    await start(service([sse('hits', hits(TRACE)), sse('delta', { text: 'tidewhisk is ' }), sse('delta', { text: 'fast (90).' }), sse('final', final)], seen));
    const res = await post({ q: 'fast water creatures', first: 5, filter: { sortBy: 'speed' } }, { traceparent: `00-${TRACE}-00f067aa0ba902b7-01` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(res.headers['cache-control']).toBe('no-store');
    const got = events(res.payload);
    expect(got.map((e) => e.event)).toEqual(['hits', 'delta', 'delta', 'final']);
    expect(got[0].data).toMatchObject({ hits: [{ id: 7, name: 'tidewhisk' }], filter: { types: ['water'], minStats: [{ name: 'speed', value: 75 }] }, facets: [{ type: 'water', count: 3 }], answerStatus: 'pending', traceId: TRACE });
    expect(got[3].data).toEqual({ answer: { text: 'tidewhisk is fast (90).', cited: ['tidewhisk'], source: 'model', provider: 'ollama', model: 'qwen3:1.7b', inputTokens: 210, outputTokens: 31, latencyMs: 480 }, answerStatus: 'ok' });
    expect(seen.headers?.traceparent).toMatch(new RegExp(`^00-${TRACE}-[0-9a-f]{16}-01$`));
    expect(seen.headers?.traceparent).not.toContain('00f067aa0ba902b7');
    expect(seen.body).toEqual({ q: 'fast water creatures', k: 5, filter: { sort_by: 'speed' } });
  });

  it('rejects a bad request before calling the service', async () => {
    const seen: { body?: unknown } = {};
    await start(service([], seen));
    expect((await post({ q: '' })).statusCode).toBe(400);
    const tooMany = await post({ q: 'x', first: 99 });
    expect(tooMany.statusCode).toBe(400);
    // The same { code, message } shape as /catalogues, so a client parses one error shape.
    expect(JSON.parse(tooMany.payload)).toEqual({ code: 'bad_request', message: 'first must be an integer between 1 and 30' });
    const badFilter = await post({ q: 'x', filter: [] });
    expect(JSON.parse(badFilter.payload)).toEqual({ code: 'bad_request', message: 'filter must be an object' });
    expect(seen.body).toBeUndefined();
  });

  it('answers 503 when the service is down, before any event', async () => {
    await start(async () => ({ status: 503, json: async () => ({}), body: null }));
    const res = await post({ q: 'fast water creatures' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'Search answered 503', code: 'SEARCH_UNAVAILABLE' });
  });
});
