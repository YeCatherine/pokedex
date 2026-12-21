import { describe, expect, test } from 'vitest';
import type { VisualEntry } from '@pokedex/core';
import { createLocalFind } from './localFind';

const entry = (id: number, name: string, color: string, shape: string, genus: string, text = ''): VisualEntry => ({
  id,
  name,
  color,
  shape,
  habitat: null,
  genus,
  text,
  height: 5,
  weight: 50
});

const entries = [
  entry(25, 'sparkit', 'yellow', 'quadruped', 'Fox', 'A small fox with zigzag stripes.'),
  entry(26, 'sparklion', 'yellow', 'quadruped', 'Lion'),
  entry(7, 'ripplet', 'blue', 'fish', 'Fish'),
  entry(160, 'tidewhisk', 'blue', 'fish', 'Whisker'),
  entry(300, 'owlumen', 'purple', 'wings', 'Owl')
];

describe('local find', () => {
  const find = createLocalFind(entries);

  test('species by name: prefix matches first, then contains', () => {
    expect(find('spark').species.map((e) => e.name)).toEqual(['sparkit', 'sparklion']);
    expect(find('whisk').species.map((e) => e.name)).toEqual(['tidewhisk']);
  });

  test('species by national number', () => {
    expect(find('#7').species.map((e) => e.name)).toEqual(['ripplet']);
    expect(find('160').species.map((e) => e.name)).toEqual(['tidewhisk']);
  });

  test('looks: matched by what it looks like, never repeating a species hit', () => {
    const { species, looks } = find('blue fish');
    expect(species).toEqual([]);
    expect(looks.map((h) => h.entry.name).sort()).toEqual(['ripplet', 'tidewhisk']);
    expect(looks[0].why.length).toBeGreaterThan(0);
    expect(find('sparkit').looks.map((h) => h.entry.name)).not.toContain('sparkit');
  });

  test('an empty query finds nothing; limits apply', () => {
    expect(find('  ')).toEqual({ species: [], looks: [] });
    expect(find('yellow', 1).looks).toHaveLength(1);
  });
});

describe('local find on the Explore engine', () => {
  const find = createLocalFind([
    ...entries,
    { ...entry(400, 'voltmouse', 'yellow', 'quadruped', 'Mouse'), types: ['electric'] }
  ]);

  test('everyday words are read as facets and the reason says so', () => {
    const { looks } = find('lightning mouse');
    expect(looks[0].entry.name).toBe('voltmouse');
    expect(looks[0].why).toContain('electric (type)');
  });

  test('a plain name is a name search, not a description', () => {
    expect(find('ripp')).toMatchObject({ species: [expect.objectContaining({ name: 'ripplet' })], looks: [] });
  });
});
