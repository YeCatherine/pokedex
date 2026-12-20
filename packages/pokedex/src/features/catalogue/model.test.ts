import { describe, expect, test } from 'vitest';
import { catalogueChips, formatOf, hitDetails, mappingOf, matchAnchor, rolesOf } from './model';

const mapping = { id: 'sku', name: 'name', text: ['description'], numeric: ['price_eur'], categorical: ['category'] };

describe('catalogue model', () => {
  test('roles and mapping round-trip; unmapped columns are not used', () => {
    const roles = rolesOf(mapping, ['sku', 'name', 'description', 'price_eur', 'category', 'notes']);
    expect(roles).toEqual({
      sku: 'id',
      name: 'name',
      description: 'text',
      price_eur: 'numeric',
      category: 'categorical',
      notes: 'ignore'
    });
    expect(mappingOf(roles)).toEqual({ mapping });
  });

  test('a mapping needs exactly one name and at most one id', () => {
    expect(mappingOf({ a: 'text' })).toEqual({ problem: 'Choose exactly one Name column.' });
    expect(mappingOf({ a: 'name', b: 'name' })).toEqual({ problem: 'Choose exactly one Name column.' });
    expect(mappingOf({ a: 'name', b: 'id', c: 'id' })).toEqual({ problem: 'Choose at most one Id column.' });
  });

  test('the understood filter reads in the file’s own column names', () => {
    expect(
      catalogueChips({
        text: '',
        names: [],
        categories: [{ column: 'category', values: ['tent', 'stove'] }],
        ranges: [
          { column: 'price_eur', min: null, max: 200 },
          { column: 'capacity_l', min: 50, max: 100 },
          { column: 'rating', min: 4.5, max: null }
        ],
        sortBy: 'weight_kg',
        descending: false
      })
    ).toEqual([
      'category: tent or stove',
      'price_eur at most 200',
      'capacity_l 50 to 100',
      'rating at least 4.5',
      'lowest weight_kg first'
    ]);
  });

  test('a hit shows its categories, then its numbers with their columns', () => {
    const hit = {
      id: 'TN-1',
      name: 'Hollow',
      score: 0,
      why: [],
      fields: { category: 'tent', price_eur: 189, weight_kg: null }
    };
    expect(hitDetails(hit, { ...mapping, numeric: ['price_eur', 'weight_kg'] })).toBe('tent · price_eur 189');
  });

  test('file names give the format; anchors are safe ids', () => {
    expect([formatOf('a.CSV'), formatOf('b.json'), formatOf('c.txt')]).toEqual(['csv', 'json', undefined]);
    expect(matchAnchor('TN 1/2')).toBe('match-TN_1_2');
  });
});
