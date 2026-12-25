/** A position on the map in CSS pixels (Leaflet layer or container points). */
export interface Point {
  x: number;
  y: number;
}

/** Room left between two markers once pushed apart, so rounding never leaves them touching. */
const GAP = 0.5;
/** Plenty for the few dozen drops a list holds; stops a pathological crowd from spinning. */
const MAX_ROUNDS = 200;

/**
 * Where to draw each square marker of `size` CSS px so that no two of them
 * overlap, as an offset from its true point. Overlapping markers hide part of
 * each other, which leaves less than 24 x 24 px to tap (WCAG 2.2, 2.5.8), so
 * each overlapping pair is pushed apart along the axis that needs the shorter
 * push, half each, until none overlap. Markers that touch nothing stay put,
 * and the same input always gives the same answer.
 */
export const declutter = (points: readonly Point[], size: number): Point[] => {
  const placed = points.map(({ x, y }) => ({ x, y }));
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let moved = false;
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i];
        const b = placed[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const shortX = size - Math.abs(dx);
        const shortY = size - Math.abs(dy);
        if (shortX <= 0 || shortY <= 0) continue;
        moved = true;
        // On the same spot, the later drop moves right; otherwise each moves away from the other.
        if (shortX <= shortY) {
          const push = (shortX + GAP) / 2;
          const sign = dx < 0 ? -1 : 1;
          a.x -= sign * push;
          b.x += sign * push;
        } else {
          const push = (shortY + GAP) / 2;
          const sign = dy < 0 ? -1 : 1;
          a.y -= sign * push;
          b.y += sign * push;
        }
      }
    }
    if (!moved) break;
  }
  return placed.map((p, i) => ({ x: p.x - points[i].x, y: p.y - points[i].y }));
};
