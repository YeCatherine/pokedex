/**
 * The plan of Drops nearby: where each drop lies from the current place,
 * north up, drawn by the app itself. It stands in for the map when no tile
 * server may be used (see chooseMap in mapSupport.ts), so it needs no tiles,
 * no key and no network. Plain numbers here; the view is DropsPlan.tsx.
 */
import type { Place } from "./geo";

/** The server's catch rule: a drop can be caught within this many metres. */
export const CATCH_RANGE_M = 40;
const METRES_PER_DEGREE = 111_320;
/** The smallest plan still shows the catch ring well inside its edge. */
const MIN_RADIUS_M = 60;
/** The farthest drop sits this far from the centre (1 is the edge). */
const FILL = 0.9;

export type PlanDrop = {
  id: string;
  label: string;
  lat?: number | null;
  lng?: number | null;
};

export type PlanPoint = { id: string; label: string; x: number; y: number };

export type Plan = {
  /** Metres from the centre to the edge of the plan. */
  radiusM: number;
  /** The catch ring's radius as a share of the plan's. */
  rangeRatio: number;
  /** Positions in [0, 1]: x grows east, y grows south. */
  points: PlanPoint[];
};

/** Metres east and north of the centre (equirectangular: fine at this scale). */
const offset = (centre: Place, lat: number, lng: number) => ({
  east:
    (lng - centre.lng) *
    METRES_PER_DEGREE *
    Math.cos((centre.lat * Math.PI) / 180),
  north: (lat - centre.lat) * METRES_PER_DEGREE,
});

export function planOf(centre: Place, drops: PlanDrop[]): Plan {
  const placed = drops.flatMap((d) =>
    d.lat != null && d.lng != null
      ? [{ id: d.id, label: d.label, ...offset(centre, d.lat, d.lng) }]
      : [],
  );
  const farthest = Math.max(
    0,
    ...placed.map((p) => Math.hypot(p.east, p.north)),
  );
  const radiusM = Math.max(MIN_RADIUS_M, farthest / FILL);
  return {
    radiusM,
    rangeRatio: CATCH_RANGE_M / radiusM,
    points: placed.map((p) => ({
      id: p.id,
      label: p.label,
      x: 0.5 + p.east / radiusM / 2,
      y: 0.5 - p.north / radiusM / 2,
    })),
  };
}

/** The plan in words, for screen readers: the list below has the details. */
export function planSummary(
  place: string,
  count: number,
  inRange: number,
): string {
  const drops = count === 1 ? "1 drop" : `${count} drops`;
  const range = inRange > 0 ? `, ${inRange} within catch range` : "";
  return `Plan of ${drops} around ${place}${range}. Each one is listed below.`;
}
