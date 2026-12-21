import { vi } from 'vitest';
import { loadPokemonDetail } from '../../shared/data/pokedexData';
import { loadCompareCreature } from './ComparePage';

vi.mock('../../shared/data/pokedexData', () => ({ loadPokemonDetail: vi.fn() }));
const loadDetail = loadPokemonDetail as unknown as ReturnType<typeof vi.fn>;

describe('loadCompareCreature (the host side of the Compare contract)', () => {
  test('maps the detail into the contract shape and passes the abort signal on', async () => {
    loadDetail.mockResolvedValue({
      pokemon: {
        id: 27,
        name: 'cloudseal',
        height: '13',
        weight: '337',
        types: [{ type: { name: 'ice' } }, { type: { name: 'water' } }],
        stats: [
          { stat: { name: 'hp' }, base_stat: '80' },
          { stat: { name: 'attack' }, base_stat: 55 }
        ]
      },
      species: null,
      warnings: []
    });
    const controller = new AbortController();
    await expect(loadCompareCreature('cloudseal', controller.signal)).resolves.toEqual({
      name: 'cloudseal',
      id: 27,
      types: ['ice', 'water'],
      stats: [
        { name: 'hp', value: 80 },
        { name: 'attack', value: 55 }
      ],
      height: 13,
      weight: 337
    });
    expect(loadDetail).toHaveBeenLastCalledWith('cloudseal', controller.signal);
  });

  test('is null for an unknown creature', async () => {
    loadDetail.mockResolvedValue(null);
    await expect(loadCompareCreature('nobody', new AbortController().signal)).resolves.toBeNull();
  });
});
