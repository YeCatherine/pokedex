import { Inject, Injectable } from '@nestjs/common';
import type { ApiConfig } from '../config';
import { API_CONFIG } from '../tokens';
import { FetchLike, SEARCH_FETCH } from '../search/search.client';

export interface DependencyHealth {
  /** False when this server runs without that service (the feature is off). */
  configured: boolean;
  ok: boolean;
  latencyMs: number | null;
  error?: string;
}

export interface Readiness {
  /** "degraded": the catalogue still works; a configured AI or drops service does not answer. */
  status: 'ok' | 'degraded';
  dependencies: { search: DependencyHealth; drops: DependencyHealth };
}

/** Longest a readiness probe waits for one service. */
const PROBE_MS = 1000;

/**
 * Readiness of the gateway's downstream services. The catalogue (PokeAPI
 * through the cache) is not probed: it already serves stale copies when the
 * upstream fails, and probing it would spend the upstream budget.
 */
@Injectable()
export class ReadinessService {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(SEARCH_FETCH) private readonly fetchFn: FetchLike
  ) {}

  private async probe(base: string, timeoutMs: number): Promise<DependencyHealth> {
    if (!base) return { configured: false, ok: false, latencyMs: null };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, PROBE_MS));
    const started = Date.now();
    try {
      const res = await this.fetchFn(`${base}/health`, {
        method: 'GET',
        headers: {},
        signal: controller.signal
      });
      const latencyMs = Date.now() - started;
      return res.status === 200
        ? { configured: true, ok: true, latencyMs }
        : {
            configured: true,
            ok: false,
            latencyMs,
            error: `answered ${res.status}`
          };
    } catch {
      return {
        configured: true,
        ok: false,
        latencyMs: null,
        error: controller.signal.aborted ? 'timeout' : 'unreachable'
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async check(): Promise<Readiness> {
    const [search, drops] = await Promise.all([
      this.probe(this.config.searchServiceUrl, this.config.searchTimeoutMs),
      this.probe(this.config.dropsServiceUrl, this.config.dropsTimeoutMs)
    ]);
    const healthy = [search, drops].every((d) => !d.configured || d.ok);
    return {
      status: healthy ? 'ok' : 'degraded',
      dependencies: { search, drops }
    };
  }
}
