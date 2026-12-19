import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import type { ApiConfig } from '../config';
import { API_CONFIG } from '../tokens';
import { childOf } from './trace-context';

export const SEARCH_FETCH = Symbol('SEARCH_FETCH');
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;

export interface SearchHit {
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

export interface SearchAnswer {
  hits: SearchHit[];
  filter: SearchFilter;
  traceId: string;
}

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

  async search(q: string, first: number, incomingTraceparent?: unknown): Promise<SearchAnswer> {
    const { body, traceId } = await this.post('/search', { q, k: first }, incomingTraceparent);
    if (typeof body.parsed !== 'object' || !body.parsed) throw unavailable('Search answered without a filter');
    const p: Json = body.parsed;
    return {
      hits: body.hits.map((h: Json) => ({ name: String(h.name), score: Number(h.score), why: (h.why ?? []).map(String) })),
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
