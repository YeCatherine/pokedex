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

/** "a", "a and b", "a, b and c". */
export const listNames = (names: string[]): string =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
