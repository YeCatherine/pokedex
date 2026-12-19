import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import type { ApiConfig } from '../config';
import { API_CONFIG } from '../tokens';
import { childOf } from './trace-context';

export const SEARCH_FETCH = Symbol('SEARCH_FETCH');
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;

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

const unavailable = (message: string, code = 'SEARCH_UNAVAILABLE') => new GraphQLError(message, { extensions: { code } });

type Json = Record<string, any>;

/** Calls the search service (services/search) with a timeout and the caller's trace context. */
@Injectable()
export class SearchClient {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(SEARCH_FETCH) private readonly fetchFn: FetchLike
  ) {}

  /** POSTs to the search service as a child span of the caller; throws SEARCH_* GraphQL errors. */
  private async post(path: string, payload: unknown, incomingTraceparent?: unknown): Promise<{ body: Json; traceId: string }> {
    if (!this.config.searchServiceUrl) throw unavailable('Search is not configured on this server');
    const trace = childOf(incomingTraceparent);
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
      throw controller.signal.aborted
        ? unavailable(`Search did not answer within ${this.config.searchTimeoutMs}ms`, 'SEARCH_TIMEOUT')
        : unavailable('Search is unreachable');
    } finally {
      clearTimeout(timer);
    }
    if (status !== 200 || !Array.isArray(body?.hits)) throw unavailable(`Search answered ${status}`);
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
      answer: body.answer
        ? {
            text: String(body.answer.text),
            cited: (body.answer.cited ?? []).map(String),
            source: String(body.answer.source),
            provider: body.answer.provider ?? null,
            model: body.answer.model ?? null,
            inputTokens: Number(body.answer.input_tokens ?? 0),
            outputTokens: Number(body.answer.output_tokens ?? 0),
            latencyMs: Number(body.answer.latency_ms ?? 0)
          }
        : null,
      answerStatus: String(body.answer_status ?? 'not-asked'),
      traceId
    };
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
}
