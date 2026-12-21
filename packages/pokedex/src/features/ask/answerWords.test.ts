import { filterChips, type AskFilter } from '@pokedex/core';
import { describe, expect, test } from 'vitest';
import { createTranslator, DICTIONARIES } from '../../i18n/translate';
import { askChips, provenance, valueNames } from './answerWords';

const FILTER: AskFilter = {
  types: ['water', 'ice'],
  minStats: [{ name: 'attack', value: 80 }],
  sortBy: 'speed',
  move: 'tide-slap',
  ability: 'thick-fur',
  evolvesFrom: 'fernlynx',
  evolvesInto: 'thornlynx',
  evolvesWithItem: true,
  names: ['cloudseal', 'fernlynx']
} as AskFilter;

describe("Ask's words", () => {
  test('English chips are exactly @pokedex/core filterChips', () => {
    expect(askChips(FILTER)).toEqual(filterChips(FILTER));
  });

  test('other languages translate the sentence and the type and stat names, keeping the edits', () => {
    const { t } = createTranslator('de', DICTIONARIES.de);
    const de = askChips(FILTER, t, valueNames(t, 'de'));
    expect(de.map((c) => c.remove)).toEqual(filterChips(FILTER).map((c) => c.remove));
    expect(de[0].label).toContain(DICTIONARIES.de['type.water']);
    expect(de[1].label).toContain(DICTIONARIES.de['stat.attack']);
    expect(de.map((c) => c.label)).not.toContain('evolves with an item');
  });

  test('provenance matches the English of @pokedex/core', () => {
    expect(provenance({ source: 'model', model: 'qwen' }, 'ok')).toBe(
      'Written by a local model (qwen) and checked against the catalogue.'
    );
    expect(provenance({ source: 'facts', model: null }, 'ungrounded')).toMatch(/did not pass the check/);
  });
});
