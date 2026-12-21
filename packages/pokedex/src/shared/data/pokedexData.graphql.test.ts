import { afterEach, vi } from 'vitest';
import {
  CARD_TYPES_BATCH,
  CATALOG_PAGE_SIZE,
  loadCardTypes,
  loadCatalog,
  loadPokemonDetail,
  SPECIES_WARNING
} from './pokedexData';

vi.mock('../../config', async () => ({
  ...(await vi.importActual<typeof import('../../config')>('../../config')),
  GRAPHQL_URL: 'http://api.test/graphql'
}));

const NAMES = Array.from({ length: 230 }, (_, i) => `creature-${i + 1}`);

/** Fake GraphQL endpoint: answers each request with the next queued body. */
const serve = (...bodies: unknown[]) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(bodies.shift()), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const variablesOf = (fetchMock: ReturnType<typeof serve>) =>
  fetchMock.mock.calls.map((call: any) => JSON.parse(call[1].body).variables);

const page = (offset: number) => {
  const slice = NAMES.slice(offset, offset + CATALOG_PAGE_SIZE);
  const end = offset + slice.length;
  return {
    data: {
      species: {
        totalCount: NAMES.length,
        edges: slice.map((name, i) => ({ node: { id: offset + i + 1, name } })),
        pageInfo: { hasNextPage: end < NAMES.length, endCursor: `cursor-${end - 1}` }
      }
    }
  };
};

const DETAIL = {
  id: 27,
  name: 'cloudseal',
  order: 27,
  height: 13,
  weight: 337,
  types: ['ice', 'water'],
  abilities: ['thick-fur'],
  moves: ['tide-slap'],
  stats: [{ name: 'hp', baseStat: 80 }],
  species: { id: 27, name: 'cloudseal', evolutionChainId: 14, names: [{ language: 'en', name: 'Cloudseal' }] }
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadCatalog over GraphQL', () => {
  test('follows endCursor until the last page', async () => {
    const fetchMock = serve(page(0), page(100), page(200));
    const entries = await loadCatalog();
    expect(entries.map((e) => e.name)).toEqual(NAMES);
    expect(entries[229]).toEqual({ id: 230, name: 'creature-230' });
    expect(variablesOf(fetchMock)).toEqual([
      { first: 100, after: null },
      { first: 100, after: 'cursor-99' },
      { first: 100, after: 'cursor-199' }
    ]);
  });

  test('fails with the kind reported by the API', async () => {
    serve({
      data: null,
      errors: [{ message: 'Upstream is unreachable', path: ['species'], extensions: { code: 'UPSTREAM_UNAVAILABLE' } }]
    });
    await expect(loadCatalog()).rejects.toMatchObject({ kind: 'unavailable' });
  });
});

describe('loadPokemonDetail over GraphQL', () => {
  test('maps the detail into the shapes the page renders', async () => {
    serve({ data: { pokemon: DETAIL } });
    const detail = await loadPokemonDetail('cloudseal');
    expect(detail!.warnings).toEqual([]);
    expect(detail!.pokemon).toMatchObject({
      id: 27,
      name: 'cloudseal',
      weight: '337',
      types: [{ type: { name: 'ice' } }, { type: { name: 'water' } }],
      abilities: [{ ability: { name: 'thick-fur' } }],
      moves: [{ move: { name: 'tide-slap' } }],
      stats: [{ stat: { name: 'hp' }, base_stat: '80' }]
    });
    expect(detail!.species).toMatchObject({
      names: [{ language: { name: 'en' }, name: 'Cloudseal' }],
      evolution_chain: { url: 'evolution-chain/14/' }
    });
  });

  test('keeps the Pokémon and warns when only the species failed', async () => {
    serve({
      data: { pokemon: { ...DETAIL, species: null } },
      errors: [{ message: 'down', path: ['pokemon', 'species'], extensions: { code: 'UPSTREAM_UNAVAILABLE' } }]
    });
    const detail = await loadPokemonDetail('cloudseal');
    expect(detail!.pokemon.name).toBe('cloudseal');
    expect(detail!.species).toBeNull();
    expect(detail!.warnings).toEqual([SPECIES_WARNING]);
  });

  test('returns null for an unknown Pokémon', async () => {
    serve({ data: { pokemon: null } });
    await expect(loadPokemonDetail('nobody')).resolves.toBeNull();
  });

  test('sends the abort signal with the request', async () => {
    const fetchMock = serve({ data: { pokemon: DETAIL } });
    const controller = new AbortController();
    await loadPokemonDetail('cloudseal', controller.signal);
    expect((fetchMock.mock.calls[0] as any)[1].signal).toBe(controller.signal);
  });

  test.each([
    ['UPSTREAM_TIMEOUT', 'timeout'],
    ['UPSTREAM_RATE_LIMITED', 'rate_limited'],
    ['INTERNAL_SERVER_ERROR', 'internal']
  ])('fails with %s as %s when the Pokémon itself failed', async (code, kind) => {
    serve({ data: { pokemon: null }, errors: [{ message: 'x', path: ['pokemon'], extensions: { code } }] });
    await expect(loadPokemonDetail('cloudseal')).rejects.toMatchObject({ kind });
  });
});

describe('loadCardTypes over GraphQL', () => {
  test('asks for all names in one request with the abort signal and leaves out nulls', async () => {
    const fetchMock = serve({
      data: { pokemons: [{ name: 'fernlynx', types: ['forest', 'earth'] }, null] },
      errors: [{ message: 'down', path: ['pokemons', 1], extensions: { code: 'UPSTREAM_UNAVAILABLE' } }]
    });
    const controller = new AbortController();
    await expect(loadCardTypes(['fernlynx', 'cloudseal'], controller.signal)).resolves.toEqual({
      fernlynx: ['forest', 'earth']
    });
    expect(variablesOf(fetchMock)).toEqual([{ names: ['fernlynx', 'cloudseal'] }]);
    expect((fetchMock.mock.calls[0] as any)[1].signal).toBe(controller.signal);
  });

  test(`splits more than ${CARD_TYPES_BATCH} names into requests the API accepts`, async () => {
    const names = NAMES.slice(0, CARD_TYPES_BATCH + 2);
    const fetchMock = serve(
      { data: { pokemons: names.slice(0, CARD_TYPES_BATCH).map((name) => ({ name, types: ['forest'] })) } },
      { data: { pokemons: names.slice(CARD_TYPES_BATCH).map((name) => ({ name, types: ['ember'] })) } }
    );
    const types = await loadCardTypes(names);
    expect(variablesOf(fetchMock).map((v: any) => v.names.length)).toEqual([CARD_TYPES_BATCH, 2]);
    expect(Object.keys(types)).toHaveLength(names.length);
    expect(types[names[names.length - 1]]).toEqual(['ember']);
  });

  test('passes an abort through instead of reporting a network error', async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        controller.abort();
        throw new DOMException('The operation was aborted.', 'AbortError');
      })
    );
    await expect(loadCardTypes(['fernlynx'], controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
