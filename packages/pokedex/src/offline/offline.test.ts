import {
  API_CACHE,
  API_CACHEABLE_STATUSES,
  isApiRequest,
  isOutdatedRuntimeCache,
  isLogoRequest,
  isMapServiceRequest,
  isSpriteRequest,
  runtimeRoute,
  SAVED_CACHE,
  savedFallback,
  SPRITE_CACHE,
  SPRITE_CACHEABLE_STATUSES,
  speciesUrls
} from './cachePolicy';
import { saveForOffline, SaveEnv } from './saveForOffline';

const ORIGIN = 'https://yecatherine.github.io';
const PROD_API = 'https://pokeapi.co/api/v2/';
const PROD_SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

describe('cache policy', () => {
  // OSM tile policy: no offline use or prefetch of tile.openstreetmap.org, only
  // the normal HTTP cache. Place search answers are not kept either.
  const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const NOMINATIM = 'https://nominatim.openstreetmap.org';
  const MAP = [OSM_TILES, NOMINATIM];

  test('map tiles and place search are map services, whatever server is configured', () => {
    expect(isMapServiceRequest('https://tile.openstreetmap.org/16/33656/21534.png', MAP, ORIGIN)).toBe(true);
    expect(isMapServiceRequest('https://a.tile.openstreetmap.org/1/0/0.png', [], ORIGIN)).toBe(true);
    expect(isMapServiceRequest(`${NOMINATIM}/search?q=Dam&format=jsonv2`, [], ORIGIN)).toBe(true);
    const own = ['https://tiles.example.org/osm/{z}/{x}/{y}.png', '/pokedex/__stub/geocoder'];
    expect(isMapServiceRequest('https://tiles.example.org/osm/3/4/5.png', own, ORIGIN)).toBe(true);
    expect(isMapServiceRequest(`${ORIGIN}/pokedex/__stub/geocoder/search?q=Dam`, own, ORIGIN)).toBe(true);
    expect(isMapServiceRequest(`${ORIGIN}/pokedex/__stub/graphql`, own, ORIGIN)).toBe(false);
    expect(isMapServiceRequest(`${PROD_API}pokemon/fernlynx`, MAP, ORIGIN)).toBe(false);
    expect(isMapServiceRequest('https://tile.openstreetmap.org.evil.test/1/0/0.png', [], ORIGIN)).toBe(false);
  });

  test('the worker never caches a map service, even under a cached base', () => {
    const bases = { api: PROD_API, sprites: PROD_SPRITES, logo: `${ORIGIN}/logo.svg`, origin: ORIGIN, map: MAP };
    expect(runtimeRoute(`${PROD_API}pokemon/fernlynx`, 'GET', bases)).toBe('api');
    expect(runtimeRoute(`${PROD_SPRITES}/other/official-artwork/1.png`, 'GET', bases)).toBe('images');
    expect(runtimeRoute(`${ORIGIN}/logo.svg`, 'GET', bases)).toBe('images');
    expect(runtimeRoute('https://tile.openstreetmap.org/16/33656/21534.png', 'GET', bases)).toBeNull();
    expect(runtimeRoute(`${NOMINATIM}/search?q=Dam`, 'GET', bases)).toBeNull();
    // A tile or geocoder server under a base the worker caches stays uncached.
    const shared = { ...bases, api: 'https://maps.example.org/', sprites: 'https://maps.example.org/' };
    const own = { ...shared, map: ['https://maps.example.org/tiles/{z}/{x}/{y}.png', 'https://maps.example.org/geo'] };
    expect(runtimeRoute('https://maps.example.org/tiles/1/0/0.png', 'GET', own)).toBeNull();
    expect(runtimeRoute('https://maps.example.org/geo/search?q=Dam', 'GET', own)).toBeNull();
    expect(runtimeRoute('https://maps.example.org/pokemon/1', 'GET', own)).toBe('api');
  });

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

  test('keeps only real answers: no opaque images that inflate the storage quota', () => {
    expect(API_CACHEABLE_STATUSES).toEqual([200]);
    expect(SPRITE_CACHEABLE_STATUSES).toEqual([200]);
  });

  test('a release clears old browsing caches but never the saved species', () => {
    expect(isOutdatedRuntimeCache('pokedex-api-v0')).toBe(true);
    expect(isOutdatedRuntimeCache(API_CACHE)).toBe(false);
    expect(isOutdatedRuntimeCache(SPRITE_CACHE)).toBe(false);
    expect(isOutdatedRuntimeCache(SAVED_CACHE)).toBe(false);
    expect([API_CACHE, SPRITE_CACHE]).not.toContain(SAVED_CACHE);
  });

  test('a route whose cache lost an entry answers from the saved species', async () => {
    const saved = { status: 200 } as Response;
    const opened: string[] = [];
    const plugin = savedFallback(async (name) => {
      opened.push(name);
      return { match: async (url: string) => (url.endsWith('/fernlynx') ? saved : undefined) } as unknown as Cache;
    });
    const request = (url: string) => ({ url }) as Request;
    const own = { status: 200 } as Response;
    await expect(plugin.cachedResponseWillBeUsed({ cachedResponse: own, request: request('x') })).resolves.toBe(own);
    await expect(
      plugin.cachedResponseWillBeUsed({ cachedResponse: null, request: request(`${PROD_API}pokemon/fernlynx`) })
    ).resolves.toBe(saved);
    await expect(
      plugin.cachedResponseWillBeUsed({ cachedResponse: undefined, request: request(`${PROD_API}pokemon/other`) })
    ).resolves.toBeNull();
    expect(opened).toEqual([SAVED_CACHE, SAVED_CACHE]);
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
    [`${PROD_SPRITES}/other/official-artwork/1.png`]: { status: 200, type: 'cors' as ResponseType },
    [`${PROD_SPRITES}/other/official-artwork/2.png`]: { status: 200, type: 'cors' as ResponseType }
  };

  test('saves the records, the evolution chain and the artwork of every stage', async () => {
    const { env, fetched, keys } = fakeEnv(routes);
    await expect(saveForOffline({ name: 'fernlynx', id: 1 }, env)).resolves.toBe(true);
    // All in the saved-species cache, which browsing never evicts; nothing in the browsing caches.
    expect(keys(SAVED_CACHE)).toEqual([
      `${PROD_API}evolution-chain/5`,
      `${PROD_API}pokemon-species/fernlynx`,
      `${PROD_API}pokemon/fernlynx`,
      `${PROD_SPRITES}/other/official-artwork/1.png`,
      `${PROD_SPRITES}/other/official-artwork/2.png`
    ]);
    expect(keys(API_CACHE)).toEqual([]);
    expect(keys(SPRITE_CACHE)).toEqual([]);
    // Artwork is fetched with CORS, so its status is known and its size counted honestly.
    expect(fetched.filter((f) => f.url.endsWith('.png')).every((f) => f.mode === 'cors')).toBe(true);
  });

  test('keeps no opaque artwork', async () => {
    const { env, keys } = fakeEnv({
      ...routes,
      [`${PROD_SPRITES}/other/official-artwork/2.png`]: { status: 0, type: 'opaque' as ResponseType }
    });
    await saveForOffline({ name: 'fernlynx', id: 1 }, env);
    expect(keys(SAVED_CACHE)).toContain(`${PROD_SPRITES}/other/official-artwork/1.png`);
    expect(keys(SAVED_CACHE)).not.toContain(`${PROD_SPRITES}/other/official-artwork/2.png`);
  });

  test('takes the id from the record when the capture has none', async () => {
    const { env, keys } = fakeEnv(routes);
    await saveForOffline({ name: 'fernlynx' }, env);
    expect(keys(SAVED_CACHE)).toContain(`${PROD_SPRITES}/other/official-artwork/1.png`);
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
    expect(keys(SAVED_CACHE)).toContain(`${PROD_API}pokemon/fernlynx`);
    expect(keys(SAVED_CACHE)).not.toContain(`${PROD_API}pokemon-species/fernlynx`);
  });

  test('in the static demo, saves the records under the URLs of their JSON files (what the app requests)', async () => {
    const { env, fetched, keys } = fakeEnv({
      [`${PROD_API}pokemon/fernlynx.json`]: routes[`${PROD_API}pokemon/fernlynx`],
      [`${PROD_API}pokemon-species/fernlynx.json`]: routes[`${PROD_API}pokemon-species/fernlynx`],
      [`${PROD_API}evolution-chain/5.json`]: routes[`${PROD_API}evolution-chain/5`],
      [`${PROD_SPRITES}/other/official-artwork/1.png`]: routes[`${PROD_SPRITES}/other/official-artwork/1.png`],
      [`${PROD_SPRITES}/other/official-artwork/2.png`]: routes[`${PROD_SPRITES}/other/official-artwork/2.png`]
    });
    await expect(saveForOffline({ name: 'fernlynx', id: 1 }, { ...env, staticApi: true })).resolves.toBe(true);
    expect(keys(SAVED_CACHE)).toEqual([
      `${PROD_API}evolution-chain/5.json`,
      `${PROD_API}pokemon-species/fernlynx.json`,
      `${PROD_API}pokemon/fernlynx.json`,
      `${PROD_SPRITES}/other/official-artwork/1.png`,
      `${PROD_SPRITES}/other/official-artwork/2.png`
    ]);
    expect(fetched.map((f) => f.url).filter((url) => url.startsWith(PROD_API) && !url.endsWith('.json'))).toEqual([]);
  });

  test('never throws: no network or no Cache Storage is just "not saved"', async () => {
    const { env } = fakeEnv({});
    await expect(saveForOffline({ name: 'fernlynx', id: 1 }, env)).resolves.toBe(false);
    await expect(
      saveForOffline({ name: 'fernlynx', id: 1 }, { ...env, caches: undefined as unknown as CacheStorage })
    ).resolves.toBe(false);
  });
});
