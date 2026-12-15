/**
 * Deterministic pseudo random generator (mulberry32).
 *
 * @param {number} seed Any 32-bit integer.
 *
 * @return {() => number} Generator returning floats in [0, 1).
 */
export const createSeededRandom = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * Picks one item from a list.
 *
 * @param {Array} items Candidates.
 * @param {Function} random Generator returning floats in [0, 1).
 *
 * @return The picked item, or undefined for an empty list.
 */
export function pickRandom<T>(items: Array<T>, random: () => number = Math.random): T | undefined {
  if (!items.length) {
    return undefined;
  }
  return items[Math.floor(random() * items.length)];
}
