/**
 * Place search through OpenStreetMap Nominatim, within its usage policy
 * (https://operations.osmfoundation.org/policies/nominatim/): a search is
 * sent only when the person submits it (the policy forbids autocomplete,
 * debounced or not), at least 3 characters, at most one request per second,
 * repeated queries answered from a cache, and nothing sent but the typed
 * text (no cookies, no location). The browser's Referer identifies the
 * app. The base URL is configurable so a self-hosted instance (or the
 * offline tests' stub) can stand in.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export interface PlaceHit {
  id: string;
  label: string;
  lat: number;
  lng: number;
}

export interface Geocoder {
  search: (text: string, signal?: AbortSignal) => Promise<PlaceHit[]>;
}

export const MIN_QUERY_LENGTH = 3;
export const MIN_INTERVAL_MS = 1000;
const MAX_RESULTS = 5;
const CACHE_SIZE = 50;

export class GeocodeError extends Error {
  constructor(readonly status: number) {
    super(status === 429 ? 'Place search is busy. Try again in a moment.' : 'Place search is not available right now.');
    this.name = 'GeocodeError';
  }
}

const normalise = (text: string) => text.trim().replace(/\s+/g, ' ');

const abortError = () => new DOMException('The search was cancelled', 'AbortError');

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

interface Row {
  place_id?: unknown;
  lat?: unknown;
  lon?: unknown;
  display_name?: unknown;
}

const toHit = (row: Row): PlaceHit | undefined => {
  const lat = Number(row.lat);
  const lng = Number(row.lon);
  if (typeof row.display_name !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { id: String(row.place_id ?? `${lat},${lng}`), label: row.display_name, lat, lng };
};

export function createGeocoder({
  baseUrl,
  fetchImpl = (...args) => fetch(...args),
  now = () => Date.now(),
  minIntervalMs = MIN_INTERVAL_MS
}: {
  baseUrl: string;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  minIntervalMs?: number;
}): Geocoder {
  const base = baseUrl.replace(/\/+$/, '');
  const cache = new Map<string, PlaceHit[]>();
  /** Earliest time the next request may leave; each request reserves its own slot. */
  let nextSlot = 0;

  return {
    async search(text, signal) {
      const q = normalise(text);
      if (q.length < MIN_QUERY_LENGTH) return [];
      const key = q.toLowerCase();
      const cached = cache.get(key);
      if (cached) return cached;

      const at = Math.max(now(), nextSlot);
      nextSlot = at + minIntervalMs;
      const wait = at - now();
      if (wait > 0) await sleep(wait, signal);
      if (signal?.aborted) throw abortError();

      const params = new URLSearchParams({ format: 'jsonv2', limit: String(MAX_RESULTS), q });
      const response = await fetchImpl(`${base}/search?${params}`, {
        signal,
        credentials: 'omit',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new GeocodeError(response.status);
      const body: unknown = await response.json();
      const hits = (Array.isArray(body) ? (body as Row[]) : [])
        .map(toHit)
        .filter((h): h is PlaceHit => !!h)
        .slice(0, MAX_RESULTS);
      if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value as string);
      cache.set(key, hits);
      return hits;
    }
  };
}

export type SearchStatus = 'idle' | 'short' | 'searching' | 'done' | 'error';

export interface PlaceSearchState {
  status: SearchStatus;
  hits: PlaceHit[];
  /** The text the hits are for. */
  query: string;
}

const IDLE: PlaceSearchState = { status: 'idle', hits: [], query: '' };

/**
 * Place search on request: `submit` searches the text once (a newer submit
 * or `clear` cancels a search still running); typing alone sends nothing.
 */
export function usePlaceSearch(geocoder: Geocoder) {
  const [state, setState] = useState<PlaceSearchState>(IDLE);
  const running = useRef<AbortController | null>(null);

  const clear = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setState(IDLE);
  }, []);

  const submit = useCallback(
    (text: string) => {
      running.current?.abort();
      const q = normalise(text);
      if (q.length < MIN_QUERY_LENGTH) {
        running.current = null;
        setState({ status: 'short', hits: [], query: q });
        return;
      }
      const ctl = new AbortController();
      running.current = ctl;
      setState({ status: 'searching', hits: [], query: q });
      geocoder.search(q, ctl.signal).then(
        (hits) => !ctl.signal.aborted && setState({ status: 'done', hits, query: q }),
        () => !ctl.signal.aborted && setState({ status: 'error', hits: [], query: q })
      );
    },
    [geocoder]
  );

  useEffect(() => () => running.current?.abort(), []);

  return { state, submit, clear };
}
