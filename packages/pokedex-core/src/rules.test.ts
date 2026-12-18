import { describe, expect, it } from 'vitest';
import { bestIndexes, COMPARE_MAX, getIdFromURL, normalise, normaliseNames } from './index';

describe('shared rules', () => {
  it('cleans collection entries: valid names once, ids from numbers or URLs', () => {
    expect(
      normalise([
        { name: 'fernlynx', id: 1, capturedAt: 't' },
        { name: 'fernlynx', id: 2 },
        { name: 'Bad Name' },
        { name: 'cloudseal', url: 'https://x.test/api/v2/pokemon/27/' },
        7
      ])
    ).toEqual([
      { name: 'fernlynx', id: 1, capturedAt: 't' },
      { name: 'cloudseal', id: 27, capturedAt: '' }
    ]);
    expect(normalise('nope')).toEqual([]);
  });

  it('normalises compare selections and finds the best values', () => {
    expect(normaliseNames([' Fernlynx', 'fernlynx', 'x y', 'a', 'b', 'c'])).toEqual(['fernlynx', 'a', 'b']);
    expect(COMPARE_MAX).toBe(3);
    expect(bestIndexes([1, 3, 3])).toEqual([1, 2]);
    expect(bestIndexes([2, 2])).toEqual([]);
    expect(bestIndexes([5, undefined])).toEqual([]);
  });

  it('reads ids from resource URLs', () => {
    expect(getIdFromURL('https://pokeapi.co/api/v2/pokemon-species/25/')).toBe(25);
    expect(getIdFromURL('')).toBeUndefined();
  });
});
