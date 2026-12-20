import { Inject, Injectable, Optional } from '@nestjs/common';
import { API_CONFIG } from '../tokens';
import type { ApiConfig } from '../config';
import { WindowBudget } from '../budget';
import { OpsMetrics } from '../ops/ops-metrics';
import { TtlCache } from './ttl-cache';
import { isValidResource, Resource } from './validators';
import { UPSTREAM_HTTP, UpstreamHttp, UpstreamResponse, UpstreamTimeoutError } from './upstream-http';

export type UpstreamErrorKind = 'not_found' | 'timeout' | 'malformed' | 'rate_limited' | 'unavailable';

/** Upstream failure translated into a small, client-facing vocabulary. */
export class UpstreamError extends Error {
  constructor(
    readonly kind: UpstreamErrorKind,
    message: string,
    readonly retryAfter?: string
  ) {
    super(message);
  }
}

/** Failures where a recently valid copy is a better answer than an error. */
const OUTAGES: ReadonlySet<UpstreamErrorKind> = new Set(['timeout', 'unavailable', 'rate_limited']);

const isOutage = (error: unknown): boolean => error instanceof UpstreamError && OUTAGES.has(error.kind);

/** A body, and whether it is an expired copy served because the upstream is failing or slow. */
export type UpstreamRead = { data: unknown; stale: false } | { data: unknown; stale: true; ageSeconds: number };

/**
 * Reads PokeAPI resources with a per-request timeout, response validation,
 * a TTL cache and de-duplication of concurrent identical requests.
 *
 * Stale-if-error: once a cached copy has expired, it is refreshed first. If the
 * upstream is down, times out or rate limits, the expired copy (younger than
 * CACHE_STALE_IF_ERROR_MS) is served instead of the error, marked stale. With
 * such a copy at hand the caller never waits the full upstream timeout: after
 * UPSTREAM_STALE_TIMEOUT_MS it gets the copy while the refresh carries on, and
 * for UPSTREAM_FAILURE_BACKOFF_MS after an outage the copy is served without
 * asking the upstream again.
 */
@Injectable()
export class PokeApiClient {
  private readonly cache: TtlCache<unknown>;

  /** Paths the upstream recently answered 404 for. */
  private readonly notFound: TtlCache<true>;

  /** Server-wide cap on upstream requests, so no mix of clients can get this server banned upstream. */
  private readonly upstreamBudget: WindowBudget;

  private readonly inFlight = new Map<string, Promise<unknown>>();

  /** path -> time until which a failed upstream is not asked again while a stale copy exists. */
  private readonly failedUntil = new Map<string, number>();

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(UPSTREAM_HTTP) private readonly http: UpstreamHttp,
    @Optional() private readonly metrics: OpsMetrics = new OpsMetrics()
  ) {
    this.cache = new TtlCache(config.cacheTtlMs, config.cacheMaxEntries, Date.now, config.cacheStaleIfErrorMs);
    this.notFound = new TtlCache(config.notFoundTtlMs, Math.max(config.cacheMaxEntries, 1), () => Date.now());
    this.upstreamBudget = new WindowBudget(config.upstreamBudget, config.upstreamBudgetWindowMs, () => Date.now());
  }

  /** @param path upstream path relative to the base URL, e.g. `pokemon/1` */
  async fetch(resource: Resource, path: string): Promise<unknown> {
    return (await this.read(resource, path)).data;
  }

  /** Like fetch, but says whether the body is a stale copy and how old it is. */
  async read(resource: Resource, path: string): Promise<UpstreamRead> {
    const cached = this.cache.get(path);
    if (cached !== undefined) {
      this.metrics.cache('hit');
      return { data: cached, stale: false };
    }
    if (this.notFound.get(path)) {
      this.metrics.cache('hit');
      throw new UpstreamError('not_found', `No ${resource} at ${path}`);
    }

    const copy = this.cache.getStaleEntry(path);
    const asStale = (): UpstreamRead => {
      this.metrics.cache('stale');
      return { data: copy!.value, stale: true, ageSeconds: Math.floor(copy!.ageMs / 1000) };
    };
    if (copy && (this.failedUntil.get(path) ?? 0) > Date.now()) return asStale();

    const refresh = this.refresh(resource, path);
    if (!copy) {
      this.metrics.cache('miss');
      return { data: await refresh, stale: false };
    }

    let timer: NodeJS.Timeout | undefined;
    const slow = new Promise<'slow'>((resolve) => {
      timer = setTimeout(() => resolve('slow'), this.config.staleTimeoutMs);
    });
    try {
      const winner = await Promise.race([refresh, slow]);
      if (winner === 'slow') {
        refresh.catch(() => undefined); // finishes in the background; its outcome lands in the cache
        return asStale();
      }
      this.metrics.cache('miss');
      return { data: winner, stale: false };
    } catch (error) {
      if (isOutage(error)) return asStale();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** One shared upstream request per path; an outage starts the backoff. */
  private refresh(resource: Resource, path: string): Promise<unknown> {
    const pending = this.inFlight.get(path);
    if (pending) return pending;
    const request = this.load(resource, path)
      .then(
        (data) => {
          this.failedUntil.delete(path);
          return data;
        },
        (error: unknown) => {
          if (error instanceof UpstreamError) this.metrics.upstreamError(error.kind);
          // Only paths with a copy to fall back on back off, which also bounds the map by the cache size.
          if (isOutage(error) && this.config.failureBackoffMs > 0 && this.cache.getStale(path) !== undefined) {
            this.failedUntil.set(path, Date.now() + this.config.failureBackoffMs);
            if (this.failedUntil.size > this.config.cacheMaxEntries) this.pruneBackoff();
          }
          throw error;
        }
      )
      .finally(() => this.inFlight.delete(path));
    this.inFlight.set(path, request);
    return request;
  }

  /** Drops finished backoffs and those whose copy has left the cache. */
  private pruneBackoff(): void {
    const now = Date.now();
    for (const [path, until] of this.failedUntil) {
      if (until <= now || this.cache.getStale(path) === undefined) this.failedUntil.delete(path);
    }
  }

  private async load(resource: Resource, path: string): Promise<unknown> {
    const url = `${this.config.upstreamBaseUrl}${path}`;
    const spend = this.upstreamBudget.take('upstream', 1);
    if (!spend.ok) {
      throw new UpstreamError('rate_limited', 'This server has used its upstream budget for now', String(spend.retryAfterSeconds));
    }
    let response: UpstreamResponse;
    try {
      response = await this.http.get(url, this.config.upstreamTimeoutMs);
    } catch (error) {
      if (error instanceof UpstreamTimeoutError) {
        throw new UpstreamError('timeout', `Upstream did not answer within ${this.config.upstreamTimeoutMs}ms`);
      }
      throw new UpstreamError('unavailable', 'Upstream is unreachable');
    }

    if (response.status === 404) {
      this.notFound.set(path, true);
      throw new UpstreamError('not_found', `No ${resource} at ${path}`);
    }
    if (response.status === 429) {
      throw new UpstreamError('rate_limited', 'Upstream rate limit reached', response.retryAfter);
    }
    if (response.status !== 200) throw new UpstreamError('unavailable', `Upstream answered ${response.status}`);
    if (!isValidResource(resource, response.data)) {
      throw new UpstreamError('malformed', `Upstream returned a malformed ${resource}`);
    }

    this.cache.set(path, response.data);
    return response.data;
  }
}
