/**
 * The point drops are shown around, where it came from, and the one copy of
 * it kept on this device: the last chosen place, rounded to 3 decimals
 * (about 100 m) in localStorage. It never leaves the device except inside
 * the drops requests themselves.
 */

export type PlaceSource = 'default' | 'device' | 'search' | 'map' | 'typed' | 'saved';

export interface Place {
  lat: number;
  lng: number;
  /** Words for "Showing drops around …". */
  label: string;
  source: PlaceSource;
}

export const PLACE_STORAGE_KEY = 'pokedex-nearby-place';

const EARTH_RADIUS_M = 6371000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres. */
export const metresBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** Rounded to 3 decimals: about 110 m of latitude, enough to come back to the same area. */
export const coarse = (value: number): number => Math.round(value * 1000) / 1000;

const isLat = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
const isLng = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;

/** "lat,lng,Label" (the label may contain commas), or undefined when it is not a place on Earth. */
export const parsePlaceSetting = (raw: string | undefined): Omit<Place, 'source'> | undefined => {
  if (!raw) return undefined;
  const [lat, lng, ...rest] = raw.split(',');
  const place = { lat: Number(lat), lng: Number(lng), label: rest.join(',').trim() };
  if (!lat?.trim() || !lng?.trim() || !isLat(place.lat) || !isLng(place.lng) || !place.label) return undefined;
  return place;
};

/** Text for a place the person picked, so a stored label never holds precise coordinates. */
/** The stored labels of a device or picked place (English in storage; the page words them). */
export const LAST_DEVICE_LABEL = 'your last location';
export const LAST_PICKED_LABEL = 'the place you picked last time';

const storedLabel = (place: Place): string => {
  switch (place.source) {
    case 'device':
      return LAST_DEVICE_LABEL;
    case 'map':
    case 'typed':
      return LAST_PICKED_LABEL;
    default:
      return place.label;
  }
};

export const saveLastPlace = (place: Place, storage: Storage | undefined = safeStorage()): void => {
  if (!storage || place.source === 'default') return;
  try {
    storage.setItem(
      PLACE_STORAGE_KEY,
      JSON.stringify({ lat: coarse(place.lat), lng: coarse(place.lng), label: storedLabel(place) })
    );
  } catch {
    // Storage refused (private mode, quota): the choice lasts for this visit.
  }
};

export const loadLastPlace = (storage: Storage | undefined = safeStorage()): Place | undefined => {
  try {
    const raw = storage?.getItem(PLACE_STORAGE_KEY);
    if (!raw) return undefined;
    const value = JSON.parse(raw) as { lat?: unknown; lng?: unknown; label?: unknown };
    if (!isLat(value.lat) || !isLng(value.lng) || typeof value.label !== 'string' || !value.label) return undefined;
    return { lat: value.lat, lng: value.lng, label: value.label.slice(0, 200), source: 'saved' };
  } catch {
    return undefined;
  }
};

function safeStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
