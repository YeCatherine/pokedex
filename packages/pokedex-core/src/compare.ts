import { SPECIES_NAME } from './collection';

/** Most creatures compared side by side. */
export const COMPARE_MAX = 3;

/** Lower-cases, drops invalid and repeated names, keeps the first COMPARE_MAX. */
export const normaliseNames = (raw: Array<string | null | undefined>): string[] => {
  const names: string[] = [];
  for (const value of raw) {
    const name = (value ?? '').trim().toLowerCase();
    if (SPECIES_NAME.test(name) && !names.includes(name)) names.push(name);
    if (names.length === COMPARE_MAX) break;
  }
  return names;
};

/**
 * Indexes of the highest values in a row, or none when fewer than two
 * values are known (nothing to compare) or all known values are equal.
 */
export const bestIndexes = (values: Array<number | undefined>): number[] => {
  const known = values.filter((v): v is number => typeof v === 'number');
  if (known.length < 2) return [];
  const max = Math.max(...known);
  if (known.every((v) => v === max)) return [];
  return values.flatMap((v, i) => (v === max ? [i] : []));
};
