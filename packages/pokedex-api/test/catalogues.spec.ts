import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { BASE, FakeUpstream } from './fake-upstream';
import { TRACE, service, sse } from './search-stream.fixtures';

const CID = 'c0123456789abcde';
const info = {
  id: CID,
  name: 'outdoor-gear',
  rows: 6,
  items: 4,
  skipped_rows: 2,
  columns: ['sku', 'name', 'price_eur'],
  mapping: { id: 'sku', name: 'name', text: [], numeric: ['price_eur'], categorical: [] },
  inferred: true,
  errors: [{ row: 2, column: 'name', message: 'The name is missing.', action: 'skipped' }],
  error_count: 3,
  build_ms: 1.5,
  limits: { max_bytes: 1000000, max_rows: 5000, max_columns: 40, max_catalogues: 8 }
};
const found = (traceId: string) => ({
  catalogue_id: CID,
  query: 'tents under 200',
  parsed: { text: '', names: [], categories: { category: ['tent'] }, ranges: { price_eur: { min: null, max: 200 } }, sort_by: null, descending: true },
  hits: [{ id: 'TN-101', name: 'Tarnfell Hollow 1', score: 0, why: ['matches the filter'], fields: { category: 'tent', price_eur: 189, weight_kg: 1.1 } }],
  facets: { category: { tent: 4, stove: 1 } },
  timings_ms: {},
  answer: { text: 'Tarnfell Hollow 1 (189).', cited: ['Tarnfell Hollow 1'], source: 'facts', provider: null, model: null, input_tokens: 0, output_tokens: 0, latency_ms: 0 },
  answer_status: 'ok',
  trace_id: traceId
});

interface Seen {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  calls: number;
}
/** A search service that answers `status` and `body` to every call and records the last one. */
const fake =
  (status: number, body: unknown, seen: Seen): FetchLike =>
  async (url, init) => {
    seen.calls += 1;
    Object.assign(seen, { url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    return { status, json: async () => body, body: null };
  };

describe('/catalogues (bring your own catalogue, relayed to the search service)', () => {
  let app: INestApplication;
  const start = async (fetch: FetchLike, env: Record<string, string> = {}) => {
    app = await createApp(
      loadConfig({ POKEAPI_UPSTREAM_URL: BASE, SEARCH_SERVICE_URL: 'http://search.test', CORS_ORIGINS: 'http://app.test', ...env }),
      new FakeUpstream(),
      fetch
    );
    await app.init();
  };
  const call = (method: 'GET' | 'POST' | 'OPTIONS', url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    inject(app.getHttpAdapter().getInstance(), {
      method,
      url,
      headers: { 'content-type': 'application/json', ...headers },
      payload: payload === undefined ? undefined : typeof payload === 'string' ? payload : JSON.stringify(payload)
    });
  afterEach(async () => app?.close());

  it('uploads a file and returns the mapping and row errors in the API shape, in the caller trace', async () => {
    const seen: Seen = { calls: 0 };
    await start(fake(201, info, seen));
    const mapping = { id: 'sku', name: 'name', numeric: ['price_eur'] };
    const res = await call('POST', '/catalogues', { name: ' outdoor-gear ', content: 'sku,name\nA,B\n', format: 'csv', mapping }, { traceparent: `00-${TRACE}-00f067aa0ba902b7-01` });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: CID,
      name: 'outdoor-gear',
      rows: 6,
      items: 4,
      skippedRows: 2,
      columns: ['sku', 'name', 'price_eur'],
      mapping: { id: 'sku', name: 'name', text: [], numeric: ['price_eur'], categorical: [] },
      inferred: true,
      errors: [{ row: 2, column: 'name', message: 'The name is missing.', action: 'skipped' }],
      errorCount: 3,
      buildMs: 1.5,
      limits: { maxBytes: 1000000, maxRows: 5000, maxColumns: 40, maxCatalogues: 8 }
    });
    expect([seen.method, seen.url]).toEqual(['POST', 'http://search.test/catalogues']);
    expect(seen.body).toEqual({ name: 'outdoor-gear', content: 'sku,name\nA,B\n', format: 'csv', mapping: { ...mapping, text: [], categorical: [] } });
    expect(seen.headers?.traceparent).toMatch(new RegExp(`^00-${TRACE}-[0-9a-f]{16}-01$`));
  });

  it('takes uploads far above the default 100 kB body limit', async () => {
    const seen: Seen = { calls: 0 };
    await start(fake(201, info, seen));
    const content = 'name\n' + 'a tent\n'.repeat(60_000);
    const res = await call('POST', '/catalogues', { name: 'big', content });
    expect(res.statusCode).toBe(201);
    expect((seen.body as { content: string }).content).toHaveLength(content.length);
  });

  it('refuses a file over the limit before calling the service, with a reason the page can show', async () => {
    const seen: Seen = { calls: 0 };
    await start(fake(201, info, seen), { CATALOGUE_MAX_BYTES: '100' });
    const res = await call('POST', '/catalogues', { name: 'x', content: 'name\n' + 'x'.repeat(100) });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ code: 'too_large', message: 'The file is 105 bytes; the limit is 100 bytes.' });
    expect(res.headers['cache-control']).toBe('no-store');
    // A body far beyond the limit is cut off while it is read, still readable cross-origin.
    const huge = await call('POST', '/catalogues', { name: 'x', content: 'y'.repeat(5000) }, { origin: 'http://app.test' });
    expect(huge.statusCode).toBe(413);
    expect(huge.json().code).toBe('too_large');
    expect(huge.headers['access-control-allow-origin']).toBe('http://app.test');
    expect(seen.calls).toBe(0);
  });

  it('rejects bad input with 400 and never calls the service', async () => {
    const seen: Seen = { calls: 0 };
    await start(fake(201, info, seen));
    for (const body of [{ content: 'a' }, { name: 'x' }, { name: 'x', content: 'a', format: 'xlsx' }, { name: 'x', content: 'a', mapping: { name: 3 } }, [1]]) {
      const res = await call('POST', '/catalogues', body);
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('bad_request');
    }
    expect((await call('POST', '/catalogues', '{"name":')).json()).toEqual({ code: 'bad_json', message: 'The request body is not valid JSON.' });
    expect((await call('GET', '/catalogues/not-an-id')).statusCode).toBe(400);
    expect((await call('POST', `/catalogues/${CID}/search`, { q: '' })).statusCode).toBe(400);
    expect((await call('POST', `/catalogues/${CID}/search/stream`, { q: 'x', first: 99 })).statusCode).toBe(400);
    expect(seen.calls).toBe(0);
  });

  it("passes the service's refusals on as they are, and 503 when it is down", async () => {
    await start(fake(422, { code: 'no_name_column', message: 'No column looks like a name.' }, { calls: 0 }));
    const refused = await call('POST', '/catalogues', { name: 'x', content: 'price\n1\n' });
    expect([refused.statusCode, refused.json()]).toEqual([422, { code: 'no_name_column', message: 'No column looks like a name.' }]);
    await app.close();
    await start(fake(404, { code: 'not_found', message: 'No catalogue with this id here. Upload the file again.' }, { calls: 0 }));
    expect((await call('GET', `/catalogues/${CID}`)).statusCode).toBe(404);
    await app.close();
    await start(async () => {
      throw new TypeError('fetch failed');
    });
    const down = await call('POST', `/catalogues/${CID}/search`, { q: 'tents' });
    expect([down.statusCode, down.json().code]).toEqual([503, 'SEARCH_UNAVAILABLE']);
  });

  it("keeps the file's own column names in the search result", async () => {
    const seen: Seen = { calls: 0 };
    await start(fake(200, found(TRACE), seen));
    const res = await call('POST', `/catalogues/${CID}/search`, { q: 'tents under 200', first: 5, answer: true });
    expect(res.statusCode).toBe(200);
    expect(seen.body).toEqual({ q: 'tents under 200', k: 5, answer: true });
    expect(res.json()).toMatchObject({
      catalogueId: CID,
      hits: [{ id: 'TN-101', name: 'Tarnfell Hollow 1', fields: { category: 'tent', price_eur: 189, weight_kg: 1.1 } }],
      filter: { categories: [{ column: 'category', values: ['tent'] }], ranges: [{ column: 'price_eur', min: null, max: 200 }], sortBy: null, descending: true },
      facets: [{ column: 'category', values: [{ value: 'tent', count: 4 }, { value: 'stove', count: 1 }] }],
      answer: { text: 'Tarnfell Hollow 1 (189).', cited: ['Tarnfell Hollow 1'], source: 'facts', inputTokens: 0 },
      answerStatus: 'ok',
      traceId: TRACE
    });
  });

  it('streams hits, the draft and the checked answer like /search/stream', async () => {
    const seen: { headers?: Record<string, string>; body?: unknown } = {};
    const final = { answer: { text: 'Tarnfell Hollow 1 costs 189.', cited: ['Tarnfell Hollow 1'], source: 'model', provider: 'ollama', model: 'qwen3:1.7b', input_tokens: 120, output_tokens: 14, latency_ms: 300 }, answer_status: 'ok' };
    await start(service([sse('hits', { ...found(TRACE), answer: null, answer_status: 'pending' }), sse('delta', { text: 'Tarnfell Hollow 1 ' }), sse('final', final)], seen));
    const res = await call('POST', `/catalogues/${CID}/search/stream`, { q: 'tents under 200' }, { traceparent: `00-${TRACE}-00f067aa0ba902b7-01` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    const got = res.payload
      .trim()
      .split('\n\n')
      .map((b) => ({ event: b.split('\n')[0].slice(7), data: JSON.parse(b.split('\n')[1].slice(6)) }));
    expect(got.map((e) => e.event)).toEqual(['hits', 'delta', 'final']);
    expect(got[0].data).toMatchObject({ catalogueId: CID, hits: [{ name: 'Tarnfell Hollow 1' }], answerStatus: 'pending', traceId: TRACE });
    expect(got[2].data).toEqual({ answer: { text: 'Tarnfell Hollow 1 costs 189.', cited: ['Tarnfell Hollow 1'], source: 'model', provider: 'ollama', model: 'qwen3:1.7b', inputTokens: 120, outputTokens: 14, latencyMs: 300 }, answerStatus: 'ok' });
    expect(seen.body).toEqual({ q: 'tents under 200', k: 10 });
    expect(seen.headers?.traceparent).toMatch(new RegExp(`^00-${TRACE}-[0-9a-f]{16}-01$`));
  });

  it('answers 404, not 503, when the catalogue is gone from the service', async () => {
    await start(fake(404, { code: 'not_found', message: 'No catalogue with this id here. Upload the file again.' }, { calls: 0 }));
    const res = await call('POST', `/catalogues/${CID}/search/stream`, { q: 'tents' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'not_found', message: 'No catalogue with this id here. Upload the file again.' });
  });

  it('allows the browser app to upload cross-origin', async () => {
    await start(fake(201, info, { calls: 0 }));
    const res = await call('OPTIONS', '/catalogues', undefined, {
      origin: 'http://app.test',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,traceparent'
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://app.test');
  });
});
