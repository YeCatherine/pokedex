import { Injectable } from '@nestjs/common';

/** Nearest-rank percentile (p in 0..100), rounded to 0.01; null for no values. */
export const percentile = (values: number[], p: number): number | null => {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * ordered.length));
  return Math.round(ordered[rank - 1] * 100) / 100;
};

const rate = (part: number, whole: number): number | null => (whole ? Math.round((part / whole) * 10000) / 10000 : null);

export interface LatencyStats {
  count: number;
  p50: number | null;
  p95: number | null;
}

const stats = (values: number[]): LatencyStats => ({ count: values.length, p50: percentile(values, 50), p95: percentile(values, 95) });

const bump = (counts: Record<string, number>, key: string) => {
  counts[key] = (counts[key] ?? 0) + 1;
};

/** Which part of the API a path belongs to; null for paths that are not counted (health, ops). */
export const routeOf = (path: string): string | null => {
  if (path.startsWith('/health') || path.startsWith('/ops')) return null;
  if (path.startsWith('/api/v2/')) return 'rest';
  if (path === '/graphql') return 'graphql';
  if (path.startsWith('/search')) return 'search';
  if (path.startsWith('/catalogues')) return 'catalogues';
  if (path.startsWith('/agent')) return 'agent';
  return 'other';
};

/** Requests whose latency is kept (the newest), for the percentiles. */
export const LATENCY_WINDOW = 500;

export interface ApiSummary {
  startedAt: string;
  uptimeS: number;
  window: { capacity: number; size: number };
  requests: { total: number; byRoute: Record<string, number>; byStatus: Record<string, number> };
  latencyMs: { all: LatencyStats; byRoute: Record<string, LatencyStats> };
  cache: { hits: number; misses: number; stale: number; hitRate: number | null };
  rateLimited: number;
  upstreamErrors: { total: number; byKind: Record<string, number> };
  search: { timeouts: number; unavailable: number };
}

/**
 * The API's own counters for the Ops page, in this process only: requests
 * by route and status class, cache hits, rate-limit rejections, upstream
 * failures, search timeouts, and the latency of the newest requests. Only
 * routes, statuses and durations are kept: no paths with names, no
 * questions, no client addresses.
 */
@Injectable()
export class OpsMetrics {
  private readonly started = Date.now();
  private total = 0;
  private readonly byRoute: Record<string, number> = {};
  private readonly byStatus: Record<string, number> = {};
  private readonly latency: Array<{ route: string; ms: number }> = [];
  private hits = 0;
  private misses = 0;
  private stale = 0;
  private rateLimited = 0;
  private readonly upstream: Record<string, number> = {};
  private searchTimeouts = 0;
  private searchUnavailable = 0;

  constructor(private readonly capacity: number = LATENCY_WINDOW) {}

  request(route: string, status: number, ms: number): void {
    this.total += 1;
    bump(this.byRoute, route);
    bump(this.byStatus, `${Math.floor(status / 100)}xx`);
    if (status === 429) this.rateLimited += 1;
    this.latency.push({ route, ms });
    if (this.latency.length > this.capacity) this.latency.shift();
  }

  cache(outcome: 'hit' | 'miss' | 'stale'): void {
    if (outcome === 'hit') this.hits += 1;
    else if (outcome === 'miss') this.misses += 1;
    else this.stale += 1;
  }

  upstreamError(kind: string): void {
    // An unknown name is an answer, not a failure of the upstream.
    if (kind !== 'not_found') bump(this.upstream, kind);
  }

  searchFailure(kind: 'timeout' | 'unavailable'): void {
    if (kind === 'timeout') this.searchTimeouts += 1;
    else this.searchUnavailable += 1;
  }

  summary(): ApiSummary {
    const byRoute: Record<string, LatencyStats> = {};
    for (const route of new Set(this.latency.map((l) => l.route))) {
      byRoute[route] = stats(this.latency.filter((l) => l.route === route).map((l) => l.ms));
    }
    const reads = this.hits + this.misses + this.stale;
    return {
      startedAt: new Date(this.started).toISOString(),
      uptimeS: Math.round((Date.now() - this.started) / 1000),
      window: { capacity: this.capacity, size: this.latency.length },
      requests: { total: this.total, byRoute: { ...this.byRoute }, byStatus: { ...this.byStatus } },
      latencyMs: { all: stats(this.latency.map((l) => l.ms)), byRoute },
      cache: { hits: this.hits, misses: this.misses, stale: this.stale, hitRate: rate(this.hits, reads) },
      rateLimited: this.rateLimited,
      upstreamErrors: { total: Object.values(this.upstream).reduce((a, b) => a + b, 0), byKind: { ...this.upstream } },
      search: { timeouts: this.searchTimeouts, unavailable: this.searchUnavailable }
    };
  }
}
