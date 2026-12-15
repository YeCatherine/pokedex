import { Inject, Injectable } from '@nestjs/common';
import { API_CONFIG } from '../tokens';
import type { ApiConfig } from '../config';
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

/**
 * Reads PokeAPI resources with a per-request timeout, response validation,
 * a TTL cache and de-duplication of concurrent identical requests. When the
 * upstream is down, times out or rate limits, an expired copy younger than
 * CACHE_STALE_IF_ERROR_MS is served instead of the error.
 */
@Injectable()
export class PokeApiClient {
  private readonly cache: TtlCache<unknown>;

  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(UPSTREAM_HTTP) private readonly http: UpstreamHttp
  ) {
    this.cache = new TtlCache(config.cacheTtlMs, config.cacheMaxEntries, Date.now, config.cacheStaleIfErrorMs);
  }

  /** @param path upstream path relative to the base URL, e.g. `pokemon/1` */
  async fetch(resource: Resource, path: string): Promise<unknown> {
    const cached = this.cache.get(path);
    if (cached !== undefined) return cached;

    const pending = this.inFlight.get(path);
    if (pending) return pending;

    const request = this.load(resource, path)
      .catch((error: unknown) => {
        const stale = error instanceof UpstreamError && OUTAGES.has(error.kind) ? this.cache.getStale(path) : undefined;
        if (stale === undefined) throw error;
        return stale;
      })
      .finally(() => this.inFlight.delete(path));
    this.inFlight.set(path, request);
    return request;
  }

  private async load(resource: Resource, path: string): Promise<unknown> {
    const url = `${this.config.upstreamBaseUrl}${path}`;
    let response: UpstreamResponse;
    try {
      response = await this.http.get(url, this.config.upstreamTimeoutMs);
    } catch (error) {
      if (error instanceof UpstreamTimeoutError) {
        throw new UpstreamError('timeout', `Upstream did not answer within ${this.config.upstreamTimeoutMs}ms`);
      }
      throw new UpstreamError('unavailable', 'Upstream is unreachable');
    }

    if (response.status === 404) throw new UpstreamError('not_found', `No ${resource} at ${path}`);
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
