import { Controller, Get, Header, HttpException, HttpStatus, Inject, Req } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import type { ApiConfig } from '../config';
import { FetchLike, Json, SEARCH_FETCH } from '../search/search.client';
import { API_CONFIG } from '../tokens';
import { ApiSummary, LatencyStats, OpsMetrics } from './ops-metrics';

type Counts = Record<string, number>;
const counts = (raw: unknown): Counts =>
  Object.fromEntries(Object.entries((raw ?? {}) as Json).map(([k, v]) => [k, Number(v)]));
const num = (raw: unknown): number | null => (raw === null || raw === undefined ? null : Number(raw));
const stage = (raw: Json | undefined): LatencyStats => ({ count: Number(raw?.count ?? 0), p50: num(raw?.p50), p95: num(raw?.p95) });

/** The search service's own summary (services/search GET /metrics/summary). */
export interface SearchSummary {
  window: { capacity: number; size: number; totalSeen: number; oldestAgeS: number | null };
  requests: { total: number; byRoute: Counts };
  answers: {
    total: number;
    bySource: Counts;
    byStatus: Counts;
    modelAsked: number;
    fallbacks: number;
    fallbackRate: number | null;
    groundedRate: number | null;
  };
  errors: { count: number; rate: number | null; byKind: Counts };
  latencyMs: { retrieval: LatencyStats; firstToken: LatencyStats; answer: LatencyStats; total: LatencyStats };
  tokens: { input: number; output: number; perRequest: number | null };
  costUsd: { total: number; perRequest: number | null; unpricedRequests: number };
  models: Array<{ provider: string; model: string; calls: number }>;
}

export interface OpsSummary {
  generatedAt: string;
  api: ApiSummary;
  /** not-configured: this server runs without search; unavailable: its summary could not be read. */
  search: { status: 'ok' | 'not-configured' | 'unavailable'; summary: SearchSummary | null };
}

/** The service's snake_case summary in this API's camelCase; route and status keys are kept as they are. */
export const toSearchSummary = (b: Json): SearchSummary => ({
  window: {
    capacity: Number(b.window?.capacity ?? 0),
    size: Number(b.window?.size ?? 0),
    totalSeen: Number(b.window?.total_seen ?? 0),
    oldestAgeS: num(b.window?.oldest_age_s)
  },
  requests: { total: Number(b.requests?.total ?? 0), byRoute: counts(b.requests?.by_route) },
  answers: {
    total: Number(b.answers?.total ?? 0),
    bySource: counts(b.answers?.by_source),
    byStatus: counts(b.answers?.by_status),
    modelAsked: Number(b.answers?.model_asked ?? 0),
    fallbacks: Number(b.answers?.fallbacks ?? 0),
    fallbackRate: num(b.answers?.fallback_rate),
    groundedRate: num(b.answers?.grounded_rate)
  },
  errors: { count: Number(b.errors?.count ?? 0), rate: num(b.errors?.rate), byKind: counts(b.errors?.by_kind) },
  latencyMs: {
    retrieval: stage(b.latency_ms?.retrieval),
    firstToken: stage(b.latency_ms?.first_token),
    answer: stage(b.latency_ms?.answer),
    total: stage(b.latency_ms?.total)
  },
  tokens: { input: Number(b.tokens?.input ?? 0), output: Number(b.tokens?.output ?? 0), perRequest: num(b.tokens?.per_request) },
  costUsd: {
    total: Number(b.cost_usd?.total ?? 0),
    perRequest: num(b.cost_usd?.per_request),
    unpricedRequests: Number(b.cost_usd?.unpriced_requests ?? 0)
  },
  models: (Array.isArray(b.models) ? b.models : []).map((m: Json) => ({
    provider: String(m.provider),
    model: String(m.model),
    calls: Number(m.calls)
  }))
});

/** Longest wait for the search service's summary; the API's own numbers never wait on it longer. */
const SUMMARY_TIMEOUT_MS = 1000;

const sameToken = (given: string, expected: string): boolean => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * GET /ops/summary: is the AI working, how fast, how often it falls back to
 * the facts answer and what it costs. The API's own counters and latency,
 * plus the search service's summary when it answers. Aggregates only, never
 * cached by the browser.
 *
 * It does not spend the client's budget (an open Ops page polls it), but has
 * a light limit of its own (OPS_RATE_LIMIT a minute), and one read of the
 * search service's summary is shared for OPS_SEARCH_CACHE_MS, so a loop on
 * this route costs the search service at most one call per window. With
 * OPS_TOKEN set it needs `Authorization: Bearer <token>`.
 */
@Controller('ops')
@SkipThrottle({ default: true })
export class OpsController {
  private cached: { at: number; value: Promise<OpsSummary['search']> } | null = null;

  constructor(
    private readonly metrics: OpsMetrics,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(SEARCH_FETCH) private readonly fetchFn: FetchLike
  ) {}

  private allowed(req: Request): boolean {
    if (!this.config.opsToken) return true;
    const header = req.headers.authorization ?? '';
    return header.startsWith('Bearer ') && sameToken(header.slice('Bearer '.length), this.config.opsToken);
  }

  /** The search service's summary, one read shared by every request in the cache window (in flight included). */
  private sharedSearchSummary(): Promise<OpsSummary['search']> {
    const now = Date.now();
    if (this.cached && now - this.cached.at < this.config.opsSearchCacheMs) return this.cached.value;
    const value = this.searchSummary();
    this.cached = { at: now, value };
    return value;
  }

  private async searchSummary(): Promise<OpsSummary['search']> {
    if (!this.config.searchServiceUrl) return { status: 'not-configured', summary: null };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(this.config.searchTimeoutMs, SUMMARY_TIMEOUT_MS));
    try {
      const res = await this.fetchFn(`${this.config.searchServiceUrl}/metrics/summary`, { method: 'GET', headers: {}, signal: controller.signal });
      if (res.status !== 200) return { status: 'unavailable', summary: null };
      const body = (await res.json()) as Json;
      return { status: 'ok', summary: toSearchSummary(body ?? {}) };
    } catch {
      return { status: 'unavailable', summary: null };
    } finally {
      clearTimeout(timer);
    }
  }

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  async summary(@Req() req: Request): Promise<OpsSummary> {
    if (!this.allowed(req)) {
      throw new HttpException(
        { code: 'unauthorized', message: 'The Ops summary needs its token (Authorization: Bearer <OPS_TOKEN>).' },
        HttpStatus.UNAUTHORIZED
      );
    }
    const search = await this.sharedSearchSummary();
    return { generatedAt: new Date().toISOString(), api: this.metrics.summary(), search };
  }
}
