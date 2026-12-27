import { loadConfig } from '../src/config';
import { OpsMetrics } from '../src/ops/ops-metrics';
import type { FetchLike } from '../src/search/search.client';
import { SearchClient } from '../src/search/search.client';
import { parentOf } from '../src/search/trace-context';
import { FALLBACK, OtlpHttpExporter, type FinishedSpan, type SpanSink, isFallback, spanSinkFromEnv } from '../src/search/tracing';

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const PARENT = '00f067aa0ba902b7';
const INCOMING = `00-${TRACE}-${PARENT}-01`;

class Recording implements SpanSink {
  spans: FinishedSpan[] = [];
  record(span: FinishedSpan): void {
    this.spans.push(span);
  }
}

const config = loadConfig({ SEARCH_SERVICE_URL: 'http://search.test' });

const hitsBody = (traceparent: string, extra: Record<string, unknown> = {}) => ({
  query: 'fast water creatures',
  parsed: {
    text: '',
    names: [],
    types: ['water'],
    move: null,
    ability: null,
    min_stats: {},
    sort_by: null,
    evolves_from: null,
    evolves_into: null,
    evolves_with_item: false
  },
  hits: [{ name: 'tidewhisk', score: 0.03, why: [] }],
  timings_ms: {},
  trace_id: traceparent.split('-')[1],
  ...extra
});

const sse = (events: Array<[string, unknown]>) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const [event, data] of events)
        controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      controller.close();
    }
  });

describe('gateway spans', () => {
  it('reads the caller span id from a traceparent, and nothing from an invalid one', () => {
    expect(parentOf(INCOMING)).toBe(PARENT);
    expect(parentOf('garbage')).toBeUndefined();
    expect(parentOf(`00-${TRACE}-${'0'.repeat(16)}-01`)).toBeUndefined();
    expect(parentOf(undefined)).toBeUndefined();
  });

  it.each([
    ['ok', false],
    ['not-asked', false],
    ['no-matches', false],
    ['ungrounded', true],
    ['timeout', true],
    ['unavailable', true],
    ['malformed', true]
  ])('answer status %s is a fallback: %s', (status, fallback) => {
    expect(isFallback(status)).toBe(fallback);
  });

  it('records one client span per search call: same trace, the id sent downstream, the caller as parent', async () => {
    const spans = new Recording();
    let sentTraceparent = '';
    const fetchFn: FetchLike = async (_url, init) => {
      sentTraceparent = init.headers.traceparent;
      return {
        status: 200,
        json: async () =>
          hitsBody(init.headers.traceparent, {
            answer: null,
            answer_status: 'ungrounded'
          })
      };
    };
    const client = new SearchClient(config, fetchFn, new OpsMetrics(), spans);
    await client.search('fast water creatures', 3, INCOMING, { answer: true });

    expect(spans.spans).toHaveLength(1);
    const [span] = spans.spans;
    expect(span.name).toBe('POST /search');
    expect(span.traceId).toBe(TRACE);
    expect(span.spanId).toBe(sentTraceparent.split('-')[2]);
    expect(span.parentSpanId).toBe(PARENT);
    expect(span.endMs).toBeGreaterThanOrEqual(span.startMs);
    expect(span.attributes).toMatchObject({
      'http.request.method': 'POST',
      'url.path': '/search',
      'http.response.status_code': 200,
      'pokedex.answer_status': 'ungrounded',
      [FALLBACK]: true
    });
    expect(span.error).toBeUndefined();
  });

  it('a plain search (no answer asked) carries no fallback attribute: no model was involved', async () => {
    const spans = new Recording();
    const fetchFn: FetchLike = async (_url, init) => ({
      status: 200,
      json: async () => hitsBody(init.headers.traceparent)
    });
    await new SearchClient(config, fetchFn, new OpsMetrics(), spans).search('fast water creatures', 3, INCOMING);
    expect(spans.spans[0].attributes).not.toHaveProperty(FALLBACK);
  });

  it('marks the span as an error when the service is unreachable', async () => {
    const spans = new Recording();
    const fetchFn: FetchLike = async () => {
      throw new Error('ECONNREFUSED');
    };
    await expect(new SearchClient(config, fetchFn, new OpsMetrics(), spans).search('q', 3, INCOMING)).rejects.toThrow('unreachable');
    expect(spans.spans).toHaveLength(1);
    expect(spans.spans[0].error).toBe('unavailable');
  });

  it('a streamed answer ends its span at the final event, with its status', async () => {
    const spans = new Recording();
    const fetchFn: FetchLike = async (_url, init) => ({
      status: 200,
      json: async () => ({}),
      body: sse([
        ['hits', { ...hitsBody(init.headers.traceparent), answer_status: 'pending' }],
        ['delta', { text: 'Tidewhisk' }],
        ['final', { answer: null, answer_status: 'ok' }]
      ]) as never
    });
    const client = new SearchClient(config, fetchFn, new OpsMetrics(), spans);
    const events = [];
    for await (const event of client.stream('fast water creatures', 3, INCOMING)) events.push(event.event);
    expect(events).toEqual(['hits', 'delta', 'final']);
    expect(spans.spans).toHaveLength(1);
    expect(spans.spans[0].name).toBe('POST /search/stream');
    expect(spans.spans[0].parentSpanId).toBe(PARENT);
    expect(spans.spans[0].attributes).toMatchObject({
      'pokedex.answer_status': 'ok',
      [FALLBACK]: false
    });
  });
});

describe('OTLP/HTTP exporter', () => {
  const span: FinishedSpan = {
    name: 'POST /search',
    traceId: TRACE,
    spanId: 'abababababababab',
    parentSpanId: PARENT,
    startMs: 1_700_000_000_000,
    endMs: 1_700_000_000_250,
    attributes: {
      'url.path': '/search',
      'http.response.status_code': 200,
      [FALLBACK]: true
    },
    error: 'timeout'
  };

  it('posts spans as OTLP JSON to <endpoint>/v1/traces, once flushed', async () => {
    const posts: Array<{ url: string; body: any }> = [];
    const exporter = new OtlpHttpExporter('http://collector.test:4318/', async (url, init) => {
      posts.push({ url, body: JSON.parse(String(init.body)) });
      return { ok: true, status: 200 };
    });
    exporter.record(span);
    await exporter.flush();

    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('http://collector.test:4318/v1/traces');
    const resource = posts[0].body.resourceSpans[0];
    expect(resource.resource.attributes).toContainEqual({
      key: 'service.name',
      value: { stringValue: 'pokedex-api' }
    });
    const sent = resource.scopeSpans[0].spans[0];
    expect(sent).toMatchObject({
      traceId: TRACE,
      spanId: 'abababababababab',
      parentSpanId: PARENT,
      name: 'POST /search',
      kind: 3, // SPAN_KIND_CLIENT
      startTimeUnixNano: '1700000000000000000',
      endTimeUnixNano: '1700000000250000000',
      status: { code: 2, message: 'timeout' }
    });
    expect(sent.attributes).toEqual(
      expect.arrayContaining([
        { key: 'url.path', value: { stringValue: '/search' } },
        { key: 'http.response.status_code', value: { intValue: '200' } },
        { key: FALLBACK, value: { boolValue: true } }
      ])
    );
  });

  it('never throws when the collector is down, and drops the batch', async () => {
    const exporter = new OtlpHttpExporter('http://collector.test:4318', async () => {
      throw new Error('ECONNREFUSED');
    });
    exporter.record(span);
    await expect(exporter.flush()).resolves.toBeUndefined();
    await expect(exporter.flush()).resolves.toBeUndefined();
  });

  it('sends a batch on its own a second after the first span, or at once when the batch is full', async () => {
    const posts: number[] = [];
    const post = async (_url: string, init: { body: string }) => {
      posts.push(JSON.parse(init.body).resourceSpans[0].scopeSpans[0].spans.length);
      return { ok: true, status: 200 };
    };
    const timed = new OtlpHttpExporter('http://collector.test:4318', post);
    timed.record(span);
    timed.record(span);
    expect(posts).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(posts).toEqual([2]);

    const full = new OtlpHttpExporter('http://collector.test:4318', post, 'pokedex-api', 2);
    full.record(span);
    full.record(span);
    await full.flush(); // nothing left: the full batch already went
    expect(posts).toEqual([2, 2]);
  });

  it('uses the global fetch by default', async () => {
    const original = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      urls.push(url);
      return new Response(null, { status: 200 });
    }) as typeof fetch;
    try {
      const exporter = new OtlpHttpExporter('http://collector.test:4318');
      exporter.record(span);
      await exporter.flush();
    } finally {
      globalThis.fetch = original;
    }
    expect(urls).toEqual(['http://collector.test:4318/v1/traces']);
  });

  it('is on only when OTEL_EXPORTER_OTLP_ENDPOINT is set', () => {
    expect(spanSinkFromEnv({})).toBeUndefined();
    expect(spanSinkFromEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318' })).toBeInstanceOf(OtlpHttpExporter);
  });
});
