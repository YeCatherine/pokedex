import { vi } from 'vitest';
import PokemonListService from './PokemonListService';
import { loadCatalog, loadPokemonDetail, SPECIES_WARNING } from './pokedexData';

vi.mock('./PokemonListService', () => ({
  __esModule: true,
  default: { getAll: vi.fn(), get: vi.fn(), getSpecies: vi.fn() }
}));

const service = PokemonListService as unknown as Record<'getAll' | 'get' | 'getSpecies', ReturnType<typeof vi.fn>>;
const httpError = (status?: number) => Object.assign(new Error('request failed'), status ? { response: { status } } : {});

describe('loadCatalog over REST (default)', () => {
  test('reads ids from the species URLs', async () => {
    service.getAll.mockResolvedValue({ data: { results: [{ name: 'fernlynx', url: '/api/v2/pokemon-species/1/' }] } });
    await expect(loadCatalog()).resolves.toEqual([{ id: 1, name: 'fernlynx' }]);
  });

  test.each([
    [undefined, 'network'],
    [429, 'rate_limited'],
    [502, 'unavailable'],
    [504, 'timeout']
  ])('maps HTTP status %s to %s', async (status, kind) => {
    service.getAll.mockRejectedValue(httpError(status));
    await expect(loadCatalog()).rejects.toMatchObject({ kind });
  });
});

describe('loadPokemonDetail over REST (default)', () => {
  test('returns null when the Pokémon is 404', async () => {
    service.get.mockRejectedValue(httpError(404));
    service.getSpecies.mockRejectedValue(httpError(404));
    await expect(loadPokemonDetail('nobody')).resolves.toBeNull();
  });

  test('keeps the Pokémon and warns when only the species failed', async () => {
    service.get.mockResolvedValue({ data: { id: 27, name: 'cloudseal' } });
    service.getSpecies.mockRejectedValue(httpError(503));
    await expect(loadPokemonDetail('cloudseal')).resolves.toEqual({
      pokemon: { id: 27, name: 'cloudseal' },
      species: null,
      warnings: [SPECIES_WARNING]
    });
  });
});
