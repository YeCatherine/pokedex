/**
 * Build-time settings of the Nearby page (REACT_APP_*, see vite.config.ts):
 *
 * - REACT_APP_MAP_TILE_URL     raster tile template; "none" draws the map without tiles
 *                              (the offline tests use a local stub instead).
 * - REACT_APP_GEOCODER_URL     Nominatim-compatible search service.
 * - REACT_APP_NEARBY_DEFAULT   "lat,lng,Label": where the page starts before any choice.
 */
import { parsePlaceSetting, Place } from './place';

const env = import.meta.env as unknown as Record<string, string | undefined>;

export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export const TILE_URL: string | null = (() => {
  const raw = env.REACT_APP_MAP_TILE_URL?.trim();
  if (raw === 'none') return null;
  return raw || OSM_TILE_URL;
})();

export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

export const GEOCODER_URL: string = (
  env.REACT_APP_GEOCODER_URL?.trim() || 'https://nominatim.openstreetmap.org'
).replace(/\/+$/, '');

export const DEFAULT_PLACE: Place = {
  ...(parsePlaceSetting(env.REACT_APP_NEARBY_DEFAULT) ?? { lat: 52.3791, lng: 4.9003, label: 'Amsterdam Centraal' }),
  source: 'default'
};

/** Zoom that shows the 40 m catch circle and the nearest drops around it. */
export const DEFAULT_ZOOM = 16;
