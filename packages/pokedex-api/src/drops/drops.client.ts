import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import type { ApiConfig } from '../config';
import { API_CONFIG } from '../tokens';
import { FetchLike, SEARCH_FETCH } from '../search/search.client';
import { childOf } from '../search/trace-context';
import type { Json } from '../json';

export interface Drop {
  id: string;
  speciesId: number;
  species: string;
  lat: number;
  lng: number;
  expiresAt: number;
  distanceM: number;
  direction: string;
  inRange: boolean;
}

export interface DropsNearby {
  now: number;
  drops: Drop[];
  traceId: string;
}

export interface CatchResult {
  caught: boolean;
  species: string | null;
  speciesId: number | null;
  reason: string | null;
  traceId: string;
}


const unavailable = (message: string, code = 'DROPS_UNAVAILABLE') => new GraphQLError(message, { extensions: { code } });

/**
 * Calls the drops service (services/drops-rs). Coordinates pass through to it
 * and are never logged here; the caller's trace context is continued.
 */
@Injectable()
export class DropsClient {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(SEARCH_FETCH) private readonly fetchFn: FetchLike
  ) {}

  private async call(path: string, init: { method: string; headers?: Record<string, string>; body?: string }, traceparent?: unknown) {
    if (!this.config.dropsServiceUrl) throw unavailable('Drops nearby is not configured on this server');
    const trace = childOf(traceparent);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.dropsTimeoutMs);
    try {
      const res = await this.fetchFn(`${this.config.dropsServiceUrl}${path}`, {
        method: init.method,
        headers: { ...(init.headers ?? {}), traceparent: trace.traceparent },
        ...(init.body === undefined ? {} : { body: init.body }),
        signal: controller.signal
      });
      return { status: res.status, body: (await res.json()) as Json, traceId: trace.traceId };
    } catch {
      throw controller.signal.aborted
        ? unavailable(`Drops did not answer within ${this.config.dropsTimeoutMs}ms`, 'DROPS_TIMEOUT')
        : unavailable('Drops is unreachable');
    } finally {
      clearTimeout(timer);
    }
  }

  async nearby(lat: number, lng: number, traceparent?: unknown): Promise<DropsNearby> {
    const { status, body, traceId } = await this.call(`/drops?lat=${lat}&lng=${lng}`, { method: 'GET' }, traceparent);
    if (status !== 200 || !Array.isArray(body?.drops)) throw unavailable(`Drops answered ${status}`);
    return {
      now: Number(body.now),
      drops: body.drops.map((d: Json) => ({
        id: String(d.id),
        speciesId: Number(d.species_id),
        species: String(d.species),
        lat: Number(d.lat),
        lng: Number(d.lng),
        expiresAt: Number(d.expires_at),
        distanceM: Number(d.distance_m),
        direction: String(d.direction),
        inRange: Boolean(d.in_range)
      })),
      traceId: typeof body.trace_id === 'string' ? body.trace_id : traceId
    };
  }

  async catchDrop(dropId: string, lat: number, lng: number, device: string, traceparent?: unknown): Promise<CatchResult> {
    const { status, body, traceId } = await this.call(
      '/catch',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-device': device },
        body: JSON.stringify({ drop_id: dropId, lat, lng })
      },
      traceparent
    );
    if ((status !== 200 && status !== 409) || typeof body?.caught !== 'boolean') throw unavailable(`Drops answered ${status}`);
    return {
      caught: body.caught,
      species: body.species ?? null,
      speciesId: body.species_id ?? null,
      reason: body.reason ?? null,
      traceId: typeof body.trace_id === 'string' ? body.trace_id : traceId
    };
  }
}
