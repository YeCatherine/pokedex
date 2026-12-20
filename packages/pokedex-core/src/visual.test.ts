import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createVisualSearch, describeEntry, editDistance, sizeClass, visualTerms, VisualEntry } from './visual';

const e = (
  name: string,
  color: string,
  shape: string,
  habitat: string | null,
  genus: string,
  text: string,
  height = 5
): VisualEntry => ({
  id: name.length,
  name,
  color,
  shape,
  habitat,
  genus,
  text,
  height,
  weight: 50
});

const sparkit = e(
  'sparkit',
  'yellow',
  'quadruped',
  'urban',
  'Spark Kit',
  'A small yellow fox kit with zigzag stripes and cheeks that crackle with static.',
  7
);
const ripplet = e(
  'ripplet',
  'blue',
  'fish',
  'waters-edge',
  'Ripple Fish',
  'A tiny blue fish with round fins that makes rings on still ponds.',
  3
);
const embermoth = e(
  'embermoth',
  'red',
  'bug-wings',
  'grassland',
  'Ember Moth',
  'A red moth whose dusty wings leave a trail of glowing sparks at night.',
  17
);
const entries = [sparkit, ripplet, embermoth];

describe('visual search', () => {
  test('describes an entry from its fields only', () => {
    expect(describeEntry(sparkit)).toBe(
      'Sparkit: a small yellow creature with a four-legged body (the Spark Kit). Lives in towns and cities. A small yellow fox kit with zigzag stripes and cheeks that crackle with static.'
    );
    expect(describeEntry({ ...ripplet, habitat: null })).not.toContain('Lives in');
  });

  test('size classes and terms', () => {
    expect([2, 5, 10, 20, 30].map(sizeClass)).toEqual(['tiny', 'small', 'medium-sized', 'large', 'huge']);
    expect(visualTerms("A fox's zigzag STRIPES!")).toEqual(['foxs', 'zigzag', 'strip']);
    expect(editDistance('yelow', 'yellow')).toBe(1);
    expect(editDistance('abc', 'xyzw', 1)).toBe(2);
  });

  test('finds by colour, shape and description words, and says what matched', () => {
    const search = createVisualSearch(entries);
    const [top] = search('yellow fox with zigzag stripes');
    expect(top.entry.name).toBe('sparkit');
    expect(top.matched.map((m) => m.kind)).toEqual(expect.arrayContaining(['colour', 'description']));
  });

  test('maps synonyms to PokeAPI values and tolerates typos', () => {
    const search = createVisualSearch(entries);
    expect(search('golden fox')[0].entry.name).toBe('sparkit');
    expect(search('crimson insect')[0].entry.name).toBe('embermoth');
    expect(search('blu fsh with rond fins')[0].entry.name).toBe('ripplet');
    expect(search('crimson insect')[0].matched).toEqual(
      expect.arrayContaining([{ term: 'crimson', feature: 'red', kind: 'colour' }])
    );
  });

  test('returns nothing for an empty or stop-word-only question', () => {
    const search = createVisualSearch(entries);
    expect(search('')).toEqual([]);
    expect(search('a creature with the')).toEqual([]);
  });
});

describe('visual search, types', () => {
  test('a type word finds species by their types, which the description never shows', () => {
    const mouse = { ...e('pikachu', 'yellow', 'quadruped', 'forest', 'Mouse', '', 4), id: 25, types: ['electric'] };
    const rat = { ...e('rattata', 'purple', 'quadruped', 'grassland', 'Mouse', '', 3), id: 19, types: ['normal'] };
    const search = createVisualSearch([rat, mouse]);
    const [first] = search('lightning mouse-like creature');
    expect(first.entry.name).toBe('pikachu');
    expect(first.matched).toContainEqual({ term: 'lightning', feature: 'electric', kind: 'type' });
    expect(describeEntry(mouse)).not.toContain('electric');
  });
});

// The same hand-written everyday questions the server tier is held to
// (services/search/evals/visual_everyday.jsonl), over the same fixture index.
describe('visual search, everyday phrasing', () => {
  const search = resolve(__dirname, '../../../services/search');
  const index = JSON.parse(readFileSync(resolve(search, 'data/visual-index.json'), 'utf8')) as {
    entries: VisualEntry[];
  };
  const cases = readFileSync(resolve(search, 'evals/visual_everyday.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { q: string; expected: string });
  const find = createVisualSearch(index.entries);

  test('"lightning mouse-like creature" finds the electric fox kit first', () => {
    expect(find('lightning mouse-like creature', 3)[0]?.entry.name).toBe('sparkit');
  });

  test('every everyday question puts the described creature first', () => {
    const misses = cases
      .map((c) => ({ ...c, got: find(c.q, 5).map((h) => h.entry.name) }))
      .filter((c) => c.got[0] !== c.expected);
    expect(misses).toEqual([]);
  });
});
