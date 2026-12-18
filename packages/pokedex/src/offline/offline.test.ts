import {
  API_CACHE,
  API_CACHEABLE_STATUSES,
  isApiRequest,
  isLogoRequest,
  isSpriteRequest,
  SPRITE_CACHE,
  SPRITE_CACHEABLE_STATUSES,
  speciesUrls
} from './cachePolicy';
import { saveForOffline, SaveEnv } from './saveForOffline';

const ORIGIN = 'https://yecatherine.github.io';
const PROD_API = 'https://pokeapi.co/api/v2/';
const PROD_SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

describe('cache policy', () => {
  test('API: GETs under the API base, same-origin or cross-origin; never POST or other hosts', () => {
    expect(isApiRequest(`${PROD_API}pokemon/fernlynx`, 'GET', PROD_API, ORIGIN)).toBe(true);
    expect(isApiRequest('https://pokeapi.co/api/v2', 'GET', PROD_API, ORIGIN)).toBe(false);
    expect(isApiRequest(`${PROD_API}pokemon/fernlynx`, 'POST', PROD_API, ORIGIN)).toBe(false);
    expect(isApiRequest('https://pokeapi.co/graphql/v1beta', 'POST', PROD_API, ORIGIN)).toBe(false);
    expect(isApiRequest(`${ORIGIN}/api/v2/pokemon/x`, 'GET', '/api/v2/', ORIGIN)).toBe(true);
    expect(isApiRequest(`${ORIGIN}/api/v20/pokemon/x`, 'GET', '/api/v2', ORIGIN)).toBe(false);
    expect(isApiRequest(`${ORIGIN}/pokedex/index.html`, 'GET', '/api/v2/', ORIGIN)).toBe(false);
  });

  test('artwork: GETs under the sprite base only', () => {
    expect(isSpriteRequest(`${PROD_SPRITES}/other/official-artwork/1.png`, 'GET', PROD_SPRITES, ORIGIN)).toBe(true);
    expect(
      isSpriteRequest(
        'https://raw.githubusercontent.com/PokeAPI/media/master/logo/pokeapi.svg',
        'GET',
        PROD_SPRITES,
        ORIGIN
      )
    ).toBe(false);
    expect(isSpriteRequest(`${ORIGIN}/sprites/pokemon/7.png`, 'GET', '/sprites/pokemon', ORIGIN)).toBe(true);
  });

  test('logo: exactly the configured logo URL', () => {
    const logo = 'https://raw.githubusercontent.com/PokeAPI/media/master/logo/pokeapi.svg?sanitize=true';
    expect(isLogoRequest(logo, 'GET', logo, ORIGIN)).toBe(true);
    expect(
      isLogoRequest('https://raw.githubusercontent.com/PokeAPI/media/master/logo/other.svg', 'GET', logo, ORIGIN)
    ).toBe(false);
    expect(isLogoRequest(`${ORIGIN}/fixtures/logo.svg`, 'GET', '/fixtures/logo.svg', ORIGIN)).toBe(true);
  });

  test('keeps only real answers, plus opaque images', () => {
    expect(API_CACHEABLE_STATUSES).toEqual([200]);
    expect(SPRITE_CACHEABLE_STATUSES).toEqual([0, 200]);
  });

  test('a species needs its record, its species record and its artwork', () => {
    expect(speciesUrls('fernlynx', 1, PROD_API, PROD_SPRITES, ORIGIN)).toEqual({
      data: [`${PROD_API}pokemon/fernlynx`, `${PROD_API}pokemon-species/fernlynx`],
      artwork: [`${PROD_SPRITES}/other/official-artwork/1.png`]
    });
  });
});

/** In-memory Cache Storage and network for saveForOffline. */
const fakeEnv = (routes: Record<string, { status: number; body?: unknown; type?: ResponseType }>) => {
  const stores = new Map<string, Map<string, unknown>>();
  const fetched: Array<{ url: string; mode?: RequestMode }> = [];
  const respond = (route: { status: number; body?: unknown; type?: ResponseType } | undefined) => {
    const res = {
      ok: !!route && route.status >= 200 && route.status < 300,
      status: route?.status ?? 404,
      type: route?.type ?? 'basic',
      json: async () => route?.body,
      clone: () => res
    };
    return res as unknown as Response;
  };
  const env: SaveEnv = {
    origin: ORIGIN,
    apiBase: PROD_API,
    spriteBase: PROD_SPRITES,
    fetch: (async (url: string, init?: RequestInit) => {
      fetched.push({ url, mode: init?.mode });
      if (!(url in routes)) throw new TypeError('Failed to fetch');
      return respond(routes[url]);
    }) as typeof fetch,
    caches: {
      open: async (name: string) => {
        const store = stores.get(name) ?? new Map<string, unknown>();
        stores.set(name, store);
        return {
          match: async (url: string) => store.get(url),
          put: async (url: string, value: unknown) => void store.set(url, value)
        } as unknown as Cache;
      }
    } as unknown as CacheStorage
  };
  const keys = (name: string) => Array.from(stores.get(name)?.keys() ?? []).sort();
  return { env, fetched, keys };
};

const species = (chainId: number) => ({ evolution_chain: { url: `${PROD_API}evolution-chain/${chainId}/` } });
const chain = {
  chain: {
    species: { name: 'fernlynx', url: `${PROD_API}pokemon-species/1/` },
    evolves_to: [{ species: { name: 'thornlynx', url: `${PROD_API}pokemon-species/2/` }, evolves_to: [] }]
  }
};

describe('saveForOffline', () => {
  const routes = {
    [`${PROD_API}pokemon/fernlynx`]: { status: 200, body: { id: 1, name: 'fernlynx' } },
    [`${PROD_API}pokemon-species/fernlynx`]: { status: 200, body: species(5) },
    [`${PROD_API}evolution-chain/5`]: { status: 200, body: chain },
    [`${PROD_SPRITES}/other/official-artwork/1.png`]: { status: 0, type: 'opaque' as ResponseType },
    [`${PROD_SPRITES}/other/official-artwork/2.png`]: { status: 0, type: 'opaque' as ResponseType }
  };

  test('saves the records, the evolution chain and the artwork of every stage', async () => {
    const { env, fetched, keys } = fakeEnv(routes);
    await expect(saveForOffline({ name: 'fernlynx', id: 1 }, env)).resolves.toBe(true);
    expect(keys(API_CACHE)).toEqual([
      `${PROD_API}evolution-chain/5`,
      `${PROD_API}pokemon-species/fernlynx`,
      `${PROD_API}pokemon/fernlynx`
    ]);
    // Cross-origin artwork is fetched as an <img> would (no-cors) and kept although opaque.
    expect(keys(SPRITE_CACHE)).toEqual([
      `${PROD_SPRITES}/other/official-artwork/1.png`,
      `${PROD_SPRITES}/other/official-artwork/2.png`
    ]);
    expect(fetched.filter((f) => f.url.endsWith('.png')).every((f) => f.mode === 'no-cors')).toBe(true);
  });

  test('takes the id from the record when the capture has none', async () => {
    const { env, keys } = fakeEnv(routes);
    await saveForOffline({ name: 'fernlynx' }, env);
    expect(keys(SPRITE_CACHE)).toContain(`${PROD_SPRITES}/other/official-artwork/1.png`);
  });

  test('does not fetch again what is already saved', async () => {
    const { env, fetched } = fakeEnv(routes);
    await saveForOffline({ name: 'fernlynx', id: 1 }, env);
    const before = fetched.length;
    await expect(saveForOffline({ name: 'fernlynx', id: 1 }, env)).resolves.toBe(true);
    expect(fetched.length).toBe(before);
  });

  test('keeps no error answers, and reports a species that could not be saved', async () => {
    const { env, keys } = fakeEnv({ ...routes, [`${PROD_API}pokemon-species/fernlynx`]: { status: 503 } });
    await expect(saveForOffline({ name: 'fernlynx', id: 1 }, env)).resolves.toBe(false);
    expect(keys(API_CACHE)).toEqual([`${PROD_API}pokemon/fernlynx`]);
  });

  test('never throws: no network or no Cache Storage is just "not saved"', async () => {
    const { env } = fakeEnv({});
    await expect(saveForOffline({ name: 'fernlynx', id: 1 }, env)).resolves.toBe(false);
    await expect(
      saveForOffline({ name: 'fernlynx', id: 1 }, { ...env, caches: undefined as unknown as CacheStorage })
    ).resolves.toBe(false);
  });
});
