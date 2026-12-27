import { Inject, Injectable, Optional } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import type { ReadableStream } from 'stream/web';
import { TextDecoder } from 'util';
import type { ApiConfig } from '../config';
import { OpsMetrics } from '../ops/ops-metrics';
import { API_CONFIG } from '../tokens';
import { childOf, parentOf, type TraceContext } from './trace-context';
import { FALLBACK, isFallback, SPAN_SINK, spanSinkFromEnv, type Attribute, type SpanSink } from './tracing';
import type { Json } from '../json';

export const SEARCH_FETCH = Symbol('SEARCH_FETCH');
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }
) => Promise<{ status: number; json(): Promise<unknown>; body?: ReadableStream<Uint8Array> | null }>;

/** One event of a streamed search, in this API's (camelCase) shape. */
export type SearchStreamEvent =
  | { event: 'hits'; data: SearchAnswer }
  | { event: 'delta'; data: { text: string } }
  | { event: 'final'; data: { answer: SearchAnswerText | null; answerStatus: string } };

export interface SearchHit {
  id: number | null;
  name: string;
  score: number;
  why: string[];
}

export interface SearchFilter {
  text: string;
  names: string[];
  types: string[];
  move: string | null;
  ability: string | null;
  minStats: Array<{ name: string; value: number }>;
  sortBy: string | null;
  evolvesFrom: string | null;
  evolvesInto: string | null;
  evolvesWithItem: boolean;
}

export interface SearchRefine {
  names?: string[] | null;
  types?: string[] | null;
  move?: string | null;
  ability?: string | null;
  minStats?: Array<{ name: string; value: number }> | null;
  sortBy?: string | null;
  evolvesFrom?: string | null;
  evolvesInto?: string | null;
  evolvesWithItem?: boolean | null;
}

export interface SearchAnswerText {
  text: string;
  cited: string[];
  source: string;
  provider: string | null;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export interface SearchAnswer {
  hits: SearchHit[];
  filter: SearchFilter;
  facets: Array<{ type: string; count: number }>;
  answer: SearchAnswerText | null;
  answerStatus: string;
  traceId: string;
}

const SNAKE: Record<keyof SearchRefine, string> = {
  names: 'names',
  types: 'types',
  move: 'move',
  ability: 'ability',
  minStats: 'min_stats',
  sortBy: 'sort_by',
  evolvesFrom: 'evolves_from',
  evolvesInto: 'evolves_into',
  evolvesWithItem: 'evolves_with_item'
};

/** The edited filter in the service's shape; only the fields the caller gave. */
export const toServiceFilter = (refine: SearchRefine): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(refine) as Array<[keyof SearchRefine, unknown]>) {
    if (value === undefined || !(key in SNAKE)) continue;
    out[SNAKE[key]] =
      key === 'minStats' && Array.isArray(value) ? Object.fromEntries(value.map((s: { name: string; value: number }) => [s.name, s.value])) : value;
  }
  return out;
};

export interface DescribeAnswer {
  hits: Array<{ id: number; name: string; score: number; description: string }>;
  answer: {
    text: string;
    cited: string[];
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
  } | null;
  answerStatus: string;
  source: string;
  traceId: string;
}

export const unavailable = (message: string, code = 'SEARCH_UNAVAILABLE') => new GraphQLError(message, { extensions: { code } });

export type { Json };

/** Calls the search service (services/search) with a timeout and the caller's trace context. */
@Injectable()
export class SearchClient {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(SEARCH_FETCH) private readonly fetchFn: FetchLike,
    @Optional() private readonly metrics: OpsMetrics = new OpsMetrics(),
    @Optional() @Inject(SPAN_SINK) private readonly spans: SpanSink | undefined = spanSinkFromEnv()
  ) {}

  /** This adapter's client span for one call to the service (its id is the one sent downstream). */
  private span(path: string, trace: TraceContext, incomingTraceparent: unknown, startMs: number, attributes: Record<string, Attribute>, error?: string) {
    this.spans?.record({
      name: `POST ${path}`,
      traceId: trace.traceId,
      spanId: trace.spanId,
      parentSpanId: parentOf(incomingTraceparent),
      startMs,
      endMs: Date.now(),
      attributes: { 'http.request.method': 'POST', 'url.path': path, ...attributes },
      error
    });
  }

  /** What the answer says about fallback: only when an answer was asked for and came back. */
  private static answerAttributes(status: unknown): Record<string, Attribute> {
    if (typeof status !== 'string' || status === 'not-asked') return {};
    return { 'pokedex.answer_status': status, [FALLBACK]: isFallback(status) };
  }

  /** POSTs to the search service as a child span of the caller; throws SEARCH_* GraphQL errors. */
  private async post(path: string, payload: unknown, incomingTraceparent?: unknown): Promise<{ body: Json; traceId: string }> {
    if (!this.config.searchServiceUrl) throw unavailable('Search is not configured on this server');
    const trace = childOf(incomingTraceparent);
    const startMs = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.searchTimeoutMs);
    let status: number;
    let body: Json;
    try {
      const res = await this.fetchFn(`${this.config.searchServiceUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', traceparent: trace.traceparent },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      status = res.status;
      body = (await res.json()) as Json;
    } catch {
      this.metrics.searchFailure(controller.signal.aborted ? 'timeout' : 'unavailable');
      this.span(path, trace, incomingTraceparent, startMs, {}, controller.signal.aborted ? 'timeout' : 'unavailable');
      throw controller.signal.aborted
        ? unavailable(`Search did not answer within ${this.config.searchTimeoutMs}ms`, 'SEARCH_TIMEOUT')
        : unavailable('Search is unreachable');
    } finally {
      clearTimeout(timer);
    }
    if (status !== 200 || !Array.isArray(body?.hits)) {
      this.metrics.searchFailure('unavailable');
      this.span(path, trace, incomingTraceparent, startMs, { 'http.response.status_code': status }, 'unavailable');
      throw unavailable(`Search answered ${status}`);
    }
    this.span(path, trace, incomingTraceparent, startMs, { 'http.response.status_code': status, ...SearchClient.answerAttributes(body.answer_status) });
    return { body, traceId: typeof body.trace_id === 'string' ? body.trace_id : trace.traceId };
  }

  async search(
    q: string,
    first: number,
    incomingTraceparent?: unknown,
    options: { filter?: SearchRefine | null; answer?: boolean } = {}
  ): Promise<SearchAnswer> {
    const payload: Record<string, unknown> = { q, k: first };
    if (options.filter) payload.filter = toServiceFilter(options.filter);
    if (options.answer) payload.answer = true;
    const { body, traceId } = await this.post('/search', payload, incomingTraceparent);
    return toSearchAnswer(body, traceId);
  }

  /** Describe it: visual retrieval plus an optional grounded answer from the service's local model. */
  async describe(q: string, first: number, answer: boolean, incomingTraceparent?: unknown): Promise<DescribeAnswer> {
    const { body, traceId } = await this.post('/describe', { q, k: first, answer }, incomingTraceparent);
    const a: Json | null = body.answer ?? null;
    return {
      hits: body.hits.map((h: Json) => ({ id: Number(h.id), name: String(h.name), score: Number(h.score), description: String(h.description) })),
      answer: a
        ? {
            text: String(a.text),
            cited: (a.cited ?? []).map(String),
            provider: String(a.provider),
            model: String(a.model),
            inputTokens: Number(a.input_tokens),
            outputTokens: Number(a.output_tokens),
            latencyMs: Number(a.latency_ms)
          }
        : null,
      answerStatus: String(body.answer_status ?? 'off'),
      source: String(body.source ?? ''),
      traceId
    };
  }

  /**
   * The search service's `/search/stream` as events in this API's shape.
   * Aborting `options.abort` stops the request to the service (the browser
   * went away); the timeout covers the wait for each next piece, not the
   * whole answer.
   */
  stream(
    q: string,
    first: number,
    incomingTraceparent: unknown,
    options: { filter?: SearchRefine | null; abort?: AbortController } = {}
  ): AsyncGenerator<SearchStreamEvent> {
    const payload: Record<string, unknown> = { q, k: first };
    if (options.filter) payload.filter = toServiceFilter(options.filter);
    return this.relay('/search/stream', payload, incomingTraceparent, toSearchAnswer, options);
  }

  /**
   * Any of the service's answer streams (`hits`, `delta`, `final`) in this
   * API's shape: `toHits` maps the first event. `rejected` may turn a
   * non-200 answer into a specific error (an unknown catalogue is a 404,
   * not an outage).
   */
  async *relay<H>(
    path: string,
    payload: Record<string, unknown>,
    incomingTraceparent: unknown,
    toHits: (body: Json, traceId: string) => H,
    options: { abort?: AbortController; rejected?: (status: number, body: Json) => Error | undefined; headers?: Record<string, string> } = {}
  ): AsyncGenerator<
    | { event: 'hits'; data: H }
    | { event: 'delta'; data: { text: string } }
    | { event: 'final'; data: { answer: SearchAnswerText | null; answerStatus: string } }
  > {
    for await (const { event, data, traceId } of this.relayEvents(path, payload, incomingTraceparent, options)) {
      if (event === 'hits') yield { event, data: toHits(data, typeof data.trace_id === 'string' ? data.trace_id : traceId) };
      else if (event === 'delta') yield { event, data: { text: String(data.text ?? '') } };
      else if (event === 'final') {
        yield { event, data: { answer: data.answer ? toAnswerText(data.answer) : null, answerStatus: String(data.answer_status ?? 'ok') } };
      }
    }
  }

  /**
   * The raw events of any of the service's streams, with the stream time
   * limits: the first event must come within searchTimeoutMs; after it, a
   * local model may need seconds per step, so each later wait gets
   * searchAnswerTimeoutMs. Aborting `options.abort` (the browser went away)
   * or leaving early stops the request to the service. `traceId` is the
   * trace this request joined, for events that do not carry one.
   */
  async *relayEvents(
    path: string,
    payload: Record<string, unknown>,
    incomingTraceparent: unknown,
    options: { abort?: AbortController; rejected?: (status: number, body: Json) => Error | undefined; headers?: Record<string, string> } = {}
  ): AsyncGenerator<{ event: string; data: Json; traceId: string }> {
    if (!this.config.searchServiceUrl) throw unavailable('Search is not configured on this server');
    const trace = childOf(incomingTraceparent);
    const startMs = Date.now();
    const spanAttributes: Record<string, Attribute> = {};
    let spanError: string | undefined;
    const controller = options.abort ?? new AbortController();
    let timedOut = false;
    const stop = () => {
      timedOut = true;
      controller.abort();
    };
    let started = false;
    const limit = () => (started ? this.config.searchAnswerTimeoutMs : this.config.searchTimeoutMs);
    let timer = setTimeout(stop, limit());
    const idle = () => {
      clearTimeout(timer);
      timer = setTimeout(stop, limit());
    };
    try {
      let res: Awaited<ReturnType<FetchLike>>;
      try {
        res = await this.fetchFn(`${this.config.searchServiceUrl}${path}`, {
          method: 'POST',
          headers: { ...options.headers, 'content-type': 'application/json', accept: 'text/event-stream', traceparent: trace.traceparent },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
      } catch {
        // The browser leaving aborts too: that is neither a timeout nor an outage.
        if (timedOut) this.metrics.searchFailure('timeout');
        else if (!controller.signal.aborted) this.metrics.searchFailure('unavailable');
        spanError = timedOut ? 'timeout' : controller.signal.aborted ? undefined : 'unavailable';
        throw timedOut
          ? unavailable(`Search did not answer within ${this.config.searchTimeoutMs}ms`, 'SEARCH_TIMEOUT')
          : unavailable('Search is unreachable');
      }
      spanAttributes['http.response.status_code'] = res.status;
      if (res.status !== 200 && options.rejected) {
        const body = (await res.json().catch(() => ({}))) as Json;
        const error = options.rejected(res.status, body);
        if (error) throw error;
      }
      if (res.status !== 200 || !res.body) {
        this.metrics.searchFailure('unavailable');
        spanError = 'unavailable';
        throw unavailable(`Search answered ${res.status}`);
      }
      try {
        for await (const { event, data } of readEvents(res.body, idle)) {
          if (!started) {
            started = true;
            idle();
          }
          if (event === 'final') Object.assign(spanAttributes, SearchClient.answerAttributes(data.answer_status ?? 'ok'));
          yield { event, data, traceId: trace.traceId };
        }
      } catch (err) {
        if (timedOut) {
          this.metrics.searchFailure('timeout');
          spanError = 'timeout';
          throw unavailable(`Search did not answer within ${limit()}ms`, 'SEARCH_TIMEOUT');
        }
        throw err;
      }
    } finally {
      clearTimeout(timer);
      // Leaving early (the caller stopped reading) must stop the service too.
      controller.abort();
      this.span(path, trace, incomingTraceparent, startMs, spanAttributes, spanError);
    }
  }
}

/** Server-sent events from a byte stream: `event:` and `data:` lines, a blank line ends each. */
export async function* readEvents(body: ReadableStream<Uint8Array>, onPiece: () => void = () => undefined): AsyncGenerator<{ event: string; data: Json }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      onPiece();
      buffer += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let event = 'message';
        const data: string[] = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        }
        if (data.length) yield { event, data: JSON.parse(data.join('\n')) as Json };
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export const toAnswerText = (a: Json): SearchAnswerText => ({
  text: String(a.text),
  cited: (a.cited ?? []).map(String),
  source: String(a.source),
  provider: a.provider ?? null,
  model: a.model ?? null,
  inputTokens: Number(a.input_tokens ?? 0),
  outputTokens: Number(a.output_tokens ?? 0),
  latencyMs: Number(a.latency_ms ?? 0)
});

/** The service's search result in this API's shape. */
export const toSearchAnswer = (body: Json, traceId: string): SearchAnswer => {
  if (typeof body.parsed !== 'object' || !body.parsed) throw unavailable('Search answered without a filter');
  const p: Json = body.parsed;
  return {
    hits: body.hits.map((h: Json) => ({
      id: typeof h.id === 'number' ? h.id : null,
      name: String(h.name),
      score: Number(h.score),
      why: (h.why ?? []).map(String)
    })),
    filter: {
      text: p.text ?? '',
      names: p.names ?? [],
      types: p.types ?? [],
      move: p.move ?? null,
      ability: p.ability ?? null,
      minStats: Object.entries(p.min_stats ?? {}).map(([name, value]) => ({ name, value: Number(value) })),
      sortBy: p.sort_by ?? null,
      evolvesFrom: p.evolves_from ?? null,
      evolvesInto: p.evolves_into ?? null,
      evolvesWithItem: Boolean(p.evolves_with_item)
    },
    // The Rust port returns neither facets nor answers.
    facets: Object.entries(body.facets ?? {})
      .map(([type, count]) => ({ type, count: Number(count) }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
    answer: body.answer ? toAnswerText(body.answer) : null,
    answerStatus: String(body.answer_status ?? 'not-asked'),
    traceId
  };
};
