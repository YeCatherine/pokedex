import { byDepth, ChainLink, describeDetail, flattenChain, neighbours } from './evolution';

const link = (
  name: string,
  id: number,
  evolvesTo: ChainLink[] = [],
  details: ChainLink['evolution_details'] = []
): ChainLink => ({
  species: { name, url: `/api/v2/pokemon-species/${id}/` },
  evolution_details: details,
  evolves_to: evolvesTo
});

// A branching chain like PokeAPI's Wurmple: two second stages, each with its own third stage.
const CHAIN = link('larva', 1, [
  link(
    'cocoon-a',
    2,
    [link('moth-a', 4, [], [{ trigger: { name: 'level-up' }, min_level: 10 }])],
    [{ trigger: { name: 'level-up' }, min_level: 7 }]
  ),
  link(
    'cocoon-b',
    3,
    [link('moth-b', 5, [], [{ trigger: { name: 'level-up' }, min_level: 10 }])],
    [
      { trigger: { name: 'level-up' }, min_level: 7 },
      { trigger: { name: 'use-item' }, item: { name: 'moon-stone' } }
    ]
  )
]);

describe('evolution chain', () => {
  test('flattens every branch breadth-first, with parents and conditions', () => {
    expect(flattenChain(CHAIN)).toEqual([
      { name: 'larva', id: 1, depth: 0, from: undefined, condition: '' },
      { name: 'cocoon-a', id: 2, depth: 1, from: 'larva', condition: 'Level 7' },
      { name: 'cocoon-b', id: 3, depth: 1, from: 'larva', condition: 'Level 7 or Use moon stone' },
      { name: 'moth-a', id: 4, depth: 2, from: 'cocoon-a', condition: 'Level 10' },
      { name: 'moth-b', id: 5, depth: 2, from: 'cocoon-b', condition: 'Level 10' }
    ]);
  });

  test('groups stages by depth', () => {
    expect(byDepth(flattenChain(CHAIN)).map((row) => row.map((s) => s.name))).toEqual([
      ['larva'],
      ['cocoon-a', 'cocoon-b'],
      ['moth-a', 'moth-b']
    ]);
  });

  test('finds what a species evolves from and into', () => {
    const stages = flattenChain(CHAIN);
    expect(neighbours(stages, 'larva')).toEqual({ from: undefined, into: [stages[1], stages[2]] });
    expect(neighbours(stages, 'cocoon-b')).toEqual({ from: stages[0], into: [stages[4]] });
    expect(neighbours(stages, 'moth-a')).toEqual({ from: stages[1], into: [] });
    expect(neighbours(stages, 'unknown')).toEqual({ from: undefined, into: [] });
  });

  test('describes conditions in words', () => {
    expect(describeDetail({ trigger: { name: 'level-up' }, min_level: 16 })).toBe('Level 16');
    expect(describeDetail({ trigger: { name: 'use-item' }, item: { name: 'water-stone' } })).toBe('Use water stone');
    expect(describeDetail({ trigger: { name: 'trade' } })).toBe('Trade');
    expect(describeDetail({ trigger: { name: 'trade' }, held_item: { name: 'metal-coat' } })).toBe(
      'Trade holding metal coat'
    );
    expect(describeDetail({ trigger: { name: 'level-up' }, min_happiness: 220, time_of_day: 'day' })).toBe(
      'Level up with high friendship at day'
    );
    expect(describeDetail({ trigger: { name: 'shed' } })).toBe('Shed');
    expect(describeDetail({})).toBe('');
  });

  test('copes with an empty or missing chain and repeated species', () => {
    expect(flattenChain(null)).toEqual([]);
    expect(flattenChain({ species: null, evolves_to: [] })).toEqual([]);
    expect(flattenChain(link('a', 1, [link('a', 1)])).map((s) => s.name)).toEqual(['a']);
  });
});
