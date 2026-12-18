import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import type { ApiConfig } from '../config';
import { API_CONFIG } from '../tokens';
import { childOf } from './trace-context';

export const SEARCH_FETCH = Symbol('SEARCH_FETCH');
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;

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

const unavailable = (message: string, code = 'SEARCH_UNAVAILABLE') => new GraphQLError(message, { extensions: { code } });

type Json = Record<string, any>;

/** Calls the search service (services/search) with a timeout and the caller's trace context. */
@Injectable()
export class SearchClient {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(SEARCH_FETCH) private readonly fetchFn: FetchLike
  ) {}

  async search(q: string, first: number, incomingTraceparent?: unknown): Promise<SearchAnswer> {
    if (!this.config.searchServiceUrl) throw unavailable('Search is not configured on this server');
    const trace = childOf(incomingTraceparent);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.searchTimeoutMs);
    let status: number;
    let body: Json;
    try {
      const res = await this.fetchFn(`${this.config.searchServiceUrl}/search`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', traceparent: trace.traceparent },
        body: JSON.stringify({ q, k: first }),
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
    if (status !== 200 || !Array.isArray(body?.hits) || typeof body?.parsed !== 'object') {
      throw unavailable(`Search answered ${status}`);
    }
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
      traceId: typeof body.trace_id === 'string' ? body.trace_id : trace.traceId
    };
  }
}
