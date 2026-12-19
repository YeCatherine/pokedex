import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { childOf } from '../src/search/trace-context';
import { BASE, FakeUpstream } from './fake-upstream';

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const QUERY = /* GraphQL */ `
  query Search($q: String!) {
    search(q: $q, first: 3) {
      hits { name score why }
      filter { types minStats { name value } sortBy evolvesFrom evolvesWithItem text }
      traceId
    }
  }
`;

const serviceAnswer = (traceId: string) => ({
  query: 'fast water creatures',
  parsed: { text: '', names: [], types: ['water'], move: null, ability: null, min_stats: { speed: 75 }, sort_by: null, evolves_from: null, evolves_into: null, evolves_with_item: false },
  hits: [{ name: 'tidewhisk', score: 0.03, why: ['matches the filter'] }],
  timings_ms: {},
  trace_id: traceId
});

describe('search (proxied to the search service)', () => {
  let app: INestApplication;
  let sent: Array<{ url: string; headers: Record<string, string>; body: unknown }>;

  const start = async (env: Record<string, string>, answer: FetchLike) => {
    sent = [];
    const recording: FetchLike = async (url, init) => {
      sent.push({ url, headers: init.headers, body: JSON.parse(init.body ?? '{}') });
      return answer(url, init);
    };
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, ...env }), new FakeUpstream(), recording);
    await app.init();
  };
  const ask = async (q: string, headers: Record<string, string> = {}) => {
    const res = await inject(app.getHttpAdapter().getInstance(), {
      method: 'POST',
      url: '/graphql',
      headers: { 'content-type': 'application/json', ...headers },
      payload: JSON.stringify({ query: QUERY, variables: { q } })
    });
    return { status: res.statusCode, body: res.json() };
  };
  const ok: FetchLike = async (_url, init) => {
    const traceId = init.headers.traceparent.split('-')[1];
    return { status: 200, json: async () => serviceAnswer(traceId) };
  };

  afterEach(async () => app?.close());

  it('answers with hits, the understood filter and the shared trace id', async () => {
    await start({ SEARCH_SERVICE_URL: 'http://search.test/' }, ok);
    const res = await ask('fast water creatures', { traceparent: `00-${TRACE}-00f067aa0ba902b7-01` });
    expect(res.status).toBe(200);
    expect(res.body.data.search).toEqual({
      hits: [{ name: 'tidewhisk', score: 0.03, why: ['matches the filter'] }],
      filter: { types: ['water'], minStats: [{ name: 'speed', value: 75 }], sortBy: null, evolvesFrom: null, evolvesWithItem: false, text: '' },
      traceId: TRACE
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('http://search.test/search');
    expect(sent[0].body).toEqual({ q: 'fast water creatures', k: 3 });
    // The service is called as a child of the caller's span, in the same trace.
    expect(sent[0].headers.traceparent).toMatch(new RegExp(`^00-${TRACE}-[0-9a-f]{16}-01$`));
    expect(sent[0].headers.traceparent).not.toContain('00f067aa0ba902b7');
  });

  it('starts a trace when the caller sends none', async () => {
    await start({ SEARCH_SERVICE_URL: 'http://search.test' }, ok);
    const res = await ask('ghost');
    expect(res.body.data.search.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(sent[0].headers.traceparent.split('-')[1]).toBe(res.body.data.search.traceId);
  });

  it.each([
    ['not configured', {}, ok, 'SEARCH_UNAVAILABLE'],
    ['unreachable', { SEARCH_SERVICE_URL: 'http://search.test' }, (async () => { throw new Error('ECONNREFUSED'); }) as FetchLike, 'SEARCH_UNAVAILABLE'],
    ['answering 500', { SEARCH_SERVICE_URL: 'http://search.test' }, (async () => ({ status: 500, json: async () => ({}) })) as FetchLike, 'SEARCH_UNAVAILABLE'],
    [
      'too slow',
      { SEARCH_SERVICE_URL: 'http://search.test', SEARCH_TIMEOUT_MS: '20' },
      ((_url, init) => new Promise((_, reject) => (init.signal as unknown as { addEventListener(type: string, listener: () => void): void }).addEventListener('abort', () => reject(new Error('aborted'))))) as FetchLike,
      'SEARCH_TIMEOUT'
    ]
  ])('reports a search service that is %s with a stable code', async (_label, env, fetchFn, code) => {
    await start(env as Record<string, string>, fetchFn);
    const res = await ask('ghost');
    expect(res.status).toBe(200);
    expect(res.body.data).toBeNull();
    expect(res.body.errors.map((e: { extensions: { code: string } }) => e.extensions.code)).toEqual([code]);
  });

  it('rejects an empty or oversized question before calling the service', async () => {
    await start({ SEARCH_SERVICE_URL: 'http://search.test' }, ok);
    for (const q of ['   ', 'x'.repeat(201)]) {
      const res = await ask(q);
      expect(res.body.errors[0].extensions.code).toBe('BAD_USER_INPUT');
    }
    expect(sent).toHaveLength(0);
  });
  describe('describe (visual RAG, proxied)', () => {
    const DESCRIBE = /* GraphQL */ `
      query Describe($q: String!, $answer: Boolean) {
        describe(q: $q, first: 3, answer: $answer) {
          hits { id name score description }
          answer { text cited model inputTokens outputTokens }
          answerStatus
          source
          traceId
        }
      }
    `;
    const run = async (variables: Record<string, unknown>) => {
      const res = await inject(app.getHttpAdapter().getInstance(), {
        method: 'POST',
        url: '/graphql',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ query: DESCRIBE, variables })
      });
      return res.json();
    };
    const service: FetchLike = async (_url, init) => {
      const traceId = init.headers.traceparent.split('-')[1];
      const asked = JSON.parse(init.body ?? '{}').answer;
      return {
        status: 200,
        json: async () => ({
          source: 'fixtures',
          hits: [{ id: 1, name: 'fernlynx', score: 0.03, description: 'Fernlynx: a small green creature.' }],
          answer: asked
            ? { text: 'That is Fernlynx.', cited: ['fernlynx'], provider: 'ollama', model: 'qwen3:1.7b', input_tokens: 290, output_tokens: 29, latency_ms: 428 }
            : null,
          answer_status: asked ? 'ok' : 'not-asked',
          trace_id: traceId
        })
      };
    };

    it('returns hits and the grounded answer, and passes the answer flag through', async () => {
      await start({ SEARCH_SERVICE_URL: 'http://search.test' }, service);
      const body = await run({ q: 'small green cat' });
      expect(sent[0].url).toBe('http://search.test/describe');
      expect(sent[0].body).toEqual({ q: 'small green cat', k: 3, answer: true });
      expect(body.data.describe).toMatchObject({
        hits: [{ id: 1, name: 'fernlynx' }],
        answer: { text: 'That is Fernlynx.', cited: ['fernlynx'], model: 'qwen3:1.7b', inputTokens: 290, outputTokens: 29 },
        answerStatus: 'ok',
        source: 'fixtures'
      });
      expect(body.data.describe.traceId).toMatch(/^[0-9a-f]{32}$/);

      const hitsOnly = await run({ q: 'small green cat', answer: false });
      expect(sent[1].body).toEqual({ q: 'small green cat', k: 3, answer: false });
      expect(hitsOnly.data.describe).toMatchObject({ answer: null, answerStatus: 'not-asked' });
    });

    it('rejects an empty question before calling the service', async () => {
      await start({ SEARCH_SERVICE_URL: 'http://search.test' }, service);
      const body = await run({ q: '   ' });
      expect(body.errors[0].extensions.code).toBe('BAD_USER_INPUT');
      expect(sent).toHaveLength(0);
    });
  });
  describe('smart search: edited filter, facets and grounded answer', () => {
    const SMART = /* GraphQL */ `
      query Smart($q: String!, $filter: SearchFilterInput, $answer: Boolean) {
        search(q: $q, first: 3, filter: $filter, answer: $answer) {
          hits { name }
          facets { type count }
          answer { text cited source provider model inputTokens outputTokens latencyMs }
          answerStatus
        }
      }
    `;
    const smart = async (variables: Record<string, unknown>) => {
      const res = await inject(app.getHttpAdapter().getInstance(), {
        method: 'POST',
        url: '/graphql',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ query: SMART, variables })
      });
      return res.json();
    };
    const withAnswer: FetchLike = async (_url, init) => ({
      status: 200,
      json: async () => ({
        ...serviceAnswer(init.headers.traceparent.split('-')[1]),
        facets: { water: 3, crystal: 1, air: 3 },
        answer: { text: 'tidewhisk has the highest speed among water types (94).', cited: ['tidewhisk'], source: 'facts', provider: null, model: null, input_tokens: 0, output_tokens: 0, latency_ms: 0 },
        answer_status: 'ok'
      })
    });

    it('sends the edited filter in the service shape and returns facets and the answer', async () => {
      await start({ SEARCH_SERVICE_URL: 'http://search.test' }, withAnswer);
      const body = await smart({
        q: 'fast water creatures',
        answer: true,
        filter: { types: ['water'], minStats: [{ name: 'speed', value: 90 }], sortBy: null }
      });
      expect(sent[0].body).toEqual({
        q: 'fast water creatures',
        k: 3,
        answer: true,
        filter: { types: ['water'], min_stats: { speed: 90 }, sort_by: null }
      });
      expect(body.data.search.facets).toEqual([
        { type: 'air', count: 3 },
        { type: 'water', count: 3 },
        { type: 'crystal', count: 1 }
      ]);
      expect(body.data.search.answer).toEqual({
        text: 'tidewhisk has the highest speed among water types (94).',
        cited: ['tidewhisk'],
        source: 'facts',
        provider: null,
        model: null,
        inputTokens: 0,
        outputTokens: 0,
        latencyMs: 0
      });
      expect(body.data.search.answerStatus).toBe('ok');
    });

    it('rejects a filter the catalogue cannot have, without calling the service', async () => {
      await start({ SEARCH_SERVICE_URL: 'http://search.test' }, withAnswer);
      for (const filter of [
        { types: ['water', 'air', 'ember'] },
        { minStats: [{ name: 'luck', value: 10 }] },
        { minStats: [{ name: 'speed', value: 0 }] },
        { sortBy: 'colour' },
        { ability: 'Not A Name' }
      ]) {
        const body = await smart({ q: 'water', filter });
        expect(body.errors[0].extensions.code).toBe('BAD_USER_INPUT');
      }
      expect(sent).toHaveLength(0);
    });

    it('works with a service that returns no facets or answer (the Rust port)', async () => {
      await start({ SEARCH_SERVICE_URL: 'http://search.test' }, ok);
      const body = await smart({ q: 'water' });
      expect(sent[0].body).toEqual({ q: 'water', k: 3 });
      expect(body.data.search).toMatchObject({ facets: [], answer: null, answerStatus: 'not-asked' });
    });
  });
});

describe('W3C trace context', () => {
  const random = (n: number) => 'ab'.repeat(n);

  it('continues a valid traceparent with a new span id and the same flags', () => {
    expect(childOf(`00-${TRACE}-00f067aa0ba902b7-00`, random)).toEqual({
      traceId: TRACE,
      spanId: 'abababababababab',
      traceparent: `00-${TRACE}-abababababababab-00`
    });
  });

  it.each([undefined, '', 'garbage', `00-${'0'.repeat(32)}-00f067aa0ba902b7-01`, `00-${TRACE}-${'0'.repeat(16)}-01`, `01-${TRACE}-00f067aa0ba902b7-01`])(
    'starts a new sampled trace for %p',
    (incoming) => {
      expect(childOf(incoming, random)).toEqual({
        traceId: 'ab'.repeat(16),
        spanId: 'ab'.repeat(8),
        traceparent: `00-${'ab'.repeat(16)}-${'ab'.repeat(8)}-01`
      });
    }
  );

});
