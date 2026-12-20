import type { OpsSummary } from './types';

/** A summary as GET /ops/summary returns it, for tests. */
export const summary = (over: Partial<OpsSummary> = {}): OpsSummary => ({
  generatedAt: '2026-12-20T12:00:00.000Z',
  api: {
    startedAt: '2026-12-20T11:00:00.000Z',
    uptimeS: 3600,
    window: { capacity: 500, size: 12 },
    requests: { total: 12, byRoute: { rest: 8, search: 4 }, byStatus: { '2xx': 11, '4xx': 1 } },
    latencyMs: {
      all: { count: 12, p50: 4.2, p95: 812 },
      byRoute: { rest: { count: 8, p50: 3.1, p95: 9.8 }, search: { count: 4, p50: 640, p95: 812 } }
    },
    cache: { hits: 6, misses: 2, stale: 0, hitRate: 0.75 },
    rateLimited: 1,
    upstreamErrors: { total: 0, byKind: {} },
    search: { timeouts: 0, unavailable: 0 }
  },
  search: {
    status: 'ok',
    summary: {
      window: { capacity: 500, size: 4, totalSeen: 4, oldestAgeS: 30 },
      requests: { total: 4, byRoute: { stream: 4 } },
      answers: {
        total: 4,
        bySource: { model: 3, facts: 1 },
        byStatus: { ok: 3, ungrounded: 1 },
        modelAsked: 4,
        fallbacks: 1,
        fallbackRate: 0.25,
        groundedRate: 0.75
      },
      errors: { count: 0, rate: 0, byKind: {} },
      latencyMs: {
        retrieval: { count: 4, p50: 2.4, p95: 3.9 },
        firstToken: { count: 3, p50: 420, p95: 1310 },
        answer: { count: 4, p50: 610, p95: 1400 },
        total: { count: 4, p50: 615, p95: 1405 }
      },
      tokens: { input: 840, output: 120, perRequest: 240 },
      costUsd: { total: 0, perRequest: 0, unpricedRequests: 0 },
      models: [{ provider: 'ollama', model: 'qwen3:1.7b', calls: 4 }]
    }
  },
  ...over
});
