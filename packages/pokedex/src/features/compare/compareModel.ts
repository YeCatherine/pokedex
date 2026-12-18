export { bestIndexes } from '@pokedex/core';

/** "a", "a and b", "a, b and c". */
export const listNames = (names: string[]): string =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
