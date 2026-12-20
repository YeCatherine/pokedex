/**
 * Places for Drops nearby: the default place (no permission needed),
 * OpenStreetMap tiles, and place search through Nominatim within its usage
 * policy (https://operations.osmfoundation.org/policies/nominatim/): the
 * app identifies itself, searches only when the person submits (the policy
 * forbids search-as-you-type), sends at most one request a second and
 * never asks the same thing twice.
 */

export type Place = { lat: number; lng: number };
export type NamedPlace = Place & { label: string };

/** Berlin, Alexanderplatz: where the offline drops fixtures are seeded. */
export const DEFAULT_PLACE: NamedPlace = {
  lat: 52.52,
  lng: 13.405,
  label: "Berlin, Alexanderplatz",
};

export const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

export const NOMINATIM_URL = "https://nominatim.openstreetmap.org";
export const PLACE_MIN_INTERVAL_MS = 1000;
const USER_AGENT = "PokedexMobile/1.0 (Expo; drops nearby place search)";
const MIN_QUERY = 3;
const CACHE_SIZE = 50;

export function nominatimSearchUrl(
  base: string,
  q: string,
  language: string,
): string {
  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    limit: "5",
    "accept-language": language,
  });
  return `${base.replace(/\/+$/, "")}/search?${params.toString()}`;
}

/** Nominatim's answer as places; anything without real coordinates is left out. */
export function parseNominatim(body: unknown): NamedPlace[] {
  if (!Array.isArray(body)) return [];
  return body.flatMap((row: unknown) => {
    if (!row || typeof row !== "object") return [];
    const { display_name, lat, lon } = row as Record<string, unknown>;
    const la = Number(lat);
    const lo = Number(lon);
    if (typeof display_name !== "string") return [];
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return [];
    if (Math.abs(la) > 90 || Math.abs(lo) > 180) return [];
    return [{ label: display_name, lat: la, lng: lo }];
  });
}

export const regionFor = (place: Place, delta = 0.01) => ({
  latitude: place.lat,
  longitude: place.lng,
  latitudeDelta: delta,
  longitudeDelta: delta,
});

type PlaceFetch = (
  url: string,
  init: { headers: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class PlaceSearchError extends Error {}

/**
 * Place search with a cache and a one-request-a-second gate. Clock, sleep
 * and fetch are passed in so the limits are tested without waiting.
 */
export function createPlaceSearch({
  fetchFn,
  baseUrl = NOMINATIM_URL,
  now = () => Date.now(),
  sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
}: {
  fetchFn: PlaceFetch;
  baseUrl?: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}) {
  const cache = new Map<string, NamedPlace[]>();
  let last = -Infinity;
  let queue: Promise<unknown> = Promise.resolve();

  const ask = async (q: string, language: string, signal?: AbortSignal) => {
    const wait = last + PLACE_MIN_INTERVAL_MS - now();
    if (wait > 0) await sleep(wait);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    last = now();
    const response = await fetchFn(nominatimSearchUrl(baseUrl, q, language), {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal,
    });
    if (!response.ok)
      throw new PlaceSearchError(`Place search answered ${response.status}`);
    return parseNominatim(await response.json());
  };

  return {
    async search(
      query: string,
      language: string,
      signal?: AbortSignal,
    ): Promise<NamedPlace[]> {
      const q = query.trim().replace(/\s+/g, " ");
      if (q.length < MIN_QUERY) return [];
      const key = `${language}|${q.toLowerCase()}`;
      const hit = cache.get(key);
      if (hit) return hit;
      // One at a time, so the gate holds for searches started together.
      const run = queue.then(() => ask(q, language, signal));
      queue = run.catch(() => undefined);
      const places = await run;
      cache.set(key, places);
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
      return places;
    },
  };
}
