import { AxiosError } from 'axios';
import { vi } from 'vitest';
import PokemonListService from './PokemonListService';
import { loadCardTypes, loadCatalog, loadPokemonDetail, SPECIES_WARNING } from './pokedexData';

vi.mock('./PokemonListService', () => ({
  __esModule: true,
  default: { getAll: vi.fn(), get: vi.fn(), getSpecies: vi.fn() }
}));

const service = PokemonListService as unknown as Record<'getAll' | 'get' | 'getSpecies', ReturnType<typeof vi.fn>>;
const httpError = (status?: number) =>
  Object.assign(new Error('request failed'), status ? { response: { status } } : {});
/** What axios 0.27 rejected with when there was no answer: the XHR as `response`, status 0. */
const xhrNetworkError = () =>
  Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', response: { status: 0 } });

describe('loadCatalog over REST (default)', () => {
  test('reads ids from the species URLs', async () => {
    service.getAll.mockResolvedValue({ data: { results: [{ name: 'fernlynx', url: '/api/v2/pokemon-species/1/' }] } });
    await expect(loadCatalog()).resolves.toEqual([{ id: 1, name: 'fernlynx' }]);
  });

  test('a browser network error (axios: XHR status 0) is "network", not "internal"', async () => {
    service.getAll.mockRejectedValue(xhrNetworkError());
    await expect(loadCatalog()).rejects.toMatchObject({ kind: 'network' });
  });

  test('an axios 1.x network error (no response at all) is "network", not "internal"', async () => {
    // The shape the 1.x XHR adapter rejects with: code ERR_NETWORK, the request, no response.
    const error = new AxiosError('Network Error', AxiosError.ERR_NETWORK, undefined, {});
    expect(error.response).toBeUndefined();
    service.getAll.mockRejectedValue(error);
    await expect(loadCatalog()).rejects.toMatchObject({ kind: 'network' });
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

describe('no answer while the browser is offline', () => {
  afterEach(() => vi.restoreAllMocks());

  test('is "offline" (not saved for offline use), not "network"', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    service.get.mockRejectedValue(xhrNetworkError());
    service.getSpecies.mockRejectedValue(xhrNetworkError());
    await expect(loadPokemonDetail('owlumen')).rejects.toMatchObject({ kind: 'offline' });
    service.getAll.mockRejectedValue(httpError());
    await expect(loadCatalog()).rejects.toMatchObject({ kind: 'offline' });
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

  test('reads the Pokémon and its species with the abort signal', async () => {
    service.get.mockResolvedValue({ data: { id: 27, name: 'cloudseal' } });
    service.getSpecies.mockResolvedValue({ data: { id: 27, name: 'cloudseal' } });
    const controller = new AbortController();
    await loadPokemonDetail('cloudseal', controller.signal);
    expect(service.get).toHaveBeenLastCalledWith('cloudseal', { signal: controller.signal });
    expect(service.getSpecies).toHaveBeenLastCalledWith('cloudseal', { signal: controller.signal });
  });

  test('rejects with an AbortError once aborted, instead of a network error', async () => {
    const controller = new AbortController();
    service.get.mockImplementation(async () => {
      controller.abort();
      throw Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' });
    });
    service.getSpecies.mockResolvedValue({ data: {} });
    await expect(loadPokemonDetail('cloudseal', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('loadCardTypes over REST (default)', () => {
  beforeEach(() => {
    // A braced body: a function returned from beforeEach runs as a teardown,
    // which would call the mock once more after every test.
    service.get.mockReset();
  });

  test('reads each Pokémon with the abort signal and leaves out failed reads', async () => {
    service.get.mockImplementation(async (name: string) => {
      if (name === 'nobody') throw httpError(404);
      return { data: { name, types: [{ type: { name: name === 'cloudseal' ? 'cloud' : 'forest' } }] } };
    });
    const controller = new AbortController();
    await expect(loadCardTypes(['fernlynx', 'nobody', 'cloudseal'], controller.signal)).resolves.toEqual({
      fernlynx: ['forest'],
      cloudseal: ['cloud']
    });
    expect(service.get.mock.calls).toEqual([
      ['fernlynx', { signal: controller.signal }],
      ['nobody', { signal: controller.signal }],
      ['cloudseal', { signal: controller.signal }]
    ]);
  });

  test('rejects with an AbortError once aborted, whatever arrived', async () => {
    const controller = new AbortController();
    service.get.mockImplementation(async (name: string) => {
      controller.abort();
      return { data: { name, types: [] } };
    });
    await expect(loadCardTypes(['fernlynx'], controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
