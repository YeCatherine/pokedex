import { describeFilter } from './AskPage';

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
