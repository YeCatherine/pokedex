/** GET /ops/summary from pokedex-api (see packages/pokedex-api/src/ops). */
export interface LatencyStats {
  count: number;
  p50: number | null;
  p95: number | null;
}

export type Counts = Record<string, number>;

export interface ApiSummary {
  startedAt: string;
  uptimeS: number;
  window: { capacity: number; size: number };
  requests: { total: number; byRoute: Counts; byStatus: Counts };
  latencyMs: { all: LatencyStats; byRoute: Record<string, LatencyStats> };
  cache: { hits: number; misses: number; stale: number; hitRate: number | null };
  rateLimited: number;
  upstreamErrors: { total: number; byKind: Counts };
  search: { timeouts: number; unavailable: number };
}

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
  search: { status: 'ok' | 'not-configured' | 'unavailable'; summary: SearchSummary | null };
}
