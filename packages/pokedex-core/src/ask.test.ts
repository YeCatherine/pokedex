import { describe, expect, test } from 'vitest';
import {
  answerProvenance,
  askAnnouncement,
  describeFilter,
  filterChips,
  mergeRefine,
  toFilterInput,
  type AskResult
} from './ask';

const empty = {
  types: [],
  move: null,
  ability: null,
  minStats: [],
  sortBy: null,
  evolvesFrom: null,
  evolvesInto: null,
  evolvesWithItem: false,
  names: []
};

describe('describeFilter', () => {
  test('says how a question was understood, in plain words', () => {
    expect(describeFilter({ ...empty, types: ['water'], minStats: [{ name: 'speed', value: 75 }] })).toEqual([
      'type: water',
      'speed at least 75'
    ]);
    expect(describeFilter({ ...empty, evolvesFrom: 'fernlynx', evolvesWithItem: true, sortBy: 'weight' })).toEqual([
      'highest weight first',
      'evolves from fernlynx',
      'evolves with an item'
    ]);
    expect(describeFilter(empty)).toEqual([]);
  });
});

describe('filterChips', () => {
  test('editable parts know how to remove themselves; the rest do not', () => {
    const chips = filterChips({
      ...empty,
      types: ['water'],
      minStats: [
        { name: 'speed', value: 75 },
        { name: 'hp', value: 40 }
      ],
      move: 'shadow-claw'
    });
    expect(chips.find((c) => c.label === 'type: water')?.remove).toEqual({ types: [] });
    expect(chips.find((c) => c.label === 'speed at least 75')?.remove).toEqual({
      minStats: [{ name: 'hp', value: 40 }]
    });
    expect(chips.find((c) => c.label === 'knows shadow-claw')?.remove).toBeUndefined();
  });
});

describe('refine', () => {
  test('later edits win field by field; nothing edited sends no filter', () => {
    const r = mergeRefine({ types: ['water'], sortBy: 'speed' }, { sortBy: null });
    expect(r).toEqual({ types: ['water'], sortBy: null });
    expect(toFilterInput({})).toBeNull();
    expect(toFilterInput(r)).toMatchObject({ types: ['water'], sortBy: null, move: undefined });
  });
});

describe('answers', () => {
  const answer = { text: 'Reefray is fastest.', cited: ['reefray'], source: 'model', model: 'qwen3:1.7b' };
  test('says who wrote the answer', () => {
    expect(answerProvenance(answer, 'ok')).toMatch(/local model \(qwen3:1\.7b\)/);
    expect(answerProvenance({ ...answer, source: 'facts' }, 'ok')).toMatch(/catalogue facts of the matches/);
    expect(answerProvenance({ ...answer, source: 'facts' }, 'rejected')).toMatch(/did not pass the check/);
  });
  test('announces the count and the answer', () => {
    const base = { hits: [], facets: [], answer: null, answerStatus: 'not-asked', filter: empty, traceId: null };
    expect(askAnnouncement(base as unknown as AskResult)).toBe('No matches.');
    expect(
      askAnnouncement({ ...base, hits: [{ id: 1, name: 'reefray', why: 'x' }], answer } as unknown as AskResult)
    ).toBe('1 match. Answer: Reefray is fastest.');
  });
});
