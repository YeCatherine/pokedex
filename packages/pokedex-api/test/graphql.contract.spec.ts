import type { INestApplication } from '@nestjs/common';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import { BASE, bodies, FakeUpstream } from './fake-upstream';
import { graphqlClient } from './graphql-client';

/** Seven original test species; list pages are cut from this array like PokeAPI does. */
const ALL = ['fernlynx', 'thornlynx', 'embermoth', 'cinderwing', 'ripplet', 'tidecrest', 'cloudseal'];

const pokemonBody = (name: string, id: number) => ({ ...bodies.pokemon, id, name, order: id, species: { name, url: `${BASE}pokemon-species/${id}/` } });
const speciesBody = (name: string, id: number) => ({
  ...bodies.species,
  id,
  name,
  names: [
    { language: { name: 'en', url: `${BASE}language/9/` }, name: name[0].toUpperCase() + name.slice(1) },
    { language: { name: 'de', url: `${BASE}language/6/` }, name: `${name} (de)` }
  ],
  evolution_chain: { url: `${BASE}evolution-chain/${Math.ceil(id / 2)}/` }
});

/** Fake upstream answering every list page and every creature of ALL. */
const upstream = (): FakeUpstream => {
  const fake = new FakeUpstream();
  for (let limit = 1; limit <= 100; limit += 1) {
    for (let offset = 0; offset <= ALL.length; offset += 1) {
      fake.on(`pokemon-species?limit=${limit}&offset=${offset}`, {
        count: ALL.length,
        next: null,
        previous: null,
        results: ALL.slice(offset, offset + limit).map((name) => ({ name, url: `${BASE}pokemon-species/${ALL.indexOf(name) + 1}/` }))
      });
    }
  }
  ALL.forEach((name, i) => {
    fake.on(`pokemon/${name}`, pokemonBody(name, i + 1));
    fake.on(`pokemon-species/${name}`, speciesBody(name, i + 1));
  });
  return fake;
};

const CATALOG = /* GraphQL */ `
  query Catalog($first: Int, $after: String, $offset: Int) {
    species(first: $first, after: $after, offset: $offset) {
      totalCount
      edges { cursor node { id name } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const DETAIL = /* GraphQL */ `
  query Detail($name: String!) {
    pokemon(name: $name) {
      id name order height weight types abilities moves
      stats { name baseStat }
      species { id name evolutionChainId names { language name } }
    }
  }
`;

describe('POST /graphql', () => {
  let app: INestApplication;
  let fake: FakeUpstream;
  let gql: ReturnType<typeof graphqlClient>;

  const start = async (env: Record<string, string> = {}) => {
    fake = upstream();
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, ...env }), fake);
    await app.init();
    gql = graphqlClient(app);
  };

  afterEach(async () => {
    await app?.close();
  });

  describe('catalog pagination', () => {
    it('returns the first page with ids taken from the upstream URLs', async () => {
      await start();
      const res = await gql(CATALOG, { first: 3 });
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.errors).toBeUndefined();
      const page = res.body.data!.species;
      expect(page.totalCount).toBe(7);
      expect(page.edges.map((e: any) => e.node)).toEqual([
        { id: 1, name: 'fernlynx' },
        { id: 2, name: 'thornlynx' },
        { id: 3, name: 'embermoth' }
      ]);
      expect(page.pageInfo).toEqual({ hasNextPage: true, endCursor: page.edges[2].cursor });
      expect(fake.calls).toEqual([`${BASE}pokemon-species?limit=3&offset=0`]);
    });

    it('walks every species exactly once by following endCursor', async () => {
      await start();
      const seen: string[] = [];
      let after: string | undefined;
      for (let pages = 0; pages < 10; pages += 1) {
        const page = (await gql(CATALOG, { first: 3, after })).body.data!.species;
        seen.push(...page.edges.map((e: any) => e.node.name));
        if (!page.pageInfo.hasNextPage) {
          expect(page.edges).toHaveLength(1);
          break;
        }
        after = page.pageInfo.endCursor;
      }
      expect(seen).toEqual(ALL);
    });

    it('starts a page after any edge cursor, not only endCursor', async () => {
      await start();
      const first = (await gql(CATALOG, { first: 4 })).body.data!.species;
      const next = (await gql(CATALOG, { first: 2, after: first.edges[1].cursor })).body.data!.species;
      expect(next.edges.map((e: any) => e.node.name)).toEqual(['embermoth', 'cinderwing']);
    });

    it('jumps to an offset', async () => {
      await start();
      const page = (await gql(CATALOG, { first: 2, offset: 5 })).body.data!.species;
      expect(page.edges.map((e: any) => e.node.name)).toEqual(['tidecrest', 'cloudseal']);
      expect(page.pageInfo.hasNextPage).toBe(false);
    });

    it('returns an empty last page past the end', async () => {
      await start();
      const page = (await gql(CATALOG, { first: 2, offset: 7 })).body.data!.species;
      expect(page).toEqual({ totalCount: 7, edges: [], pageInfo: { hasNextPage: false, endCursor: null } });
    });

    it.each([
      [{ first: 0 }],
      [{ first: 101 }],
      [{ first: 2, offset: -1 }],
      [{ first: 2, after: 'not-a-cursor' }],
      [{ first: 2, after: Buffer.from('species:1').toString('base64url'), offset: 3 }]
    ])('rejects %j as BAD_USER_INPUT without calling upstream', async (variables) => {
      await start();
      const res = await gql(CATALOG, variables);
      expect(res.status).toBe(200);
      expect(res.body.data).toBeNull();
      expect(res.body.errors!.map((e) => e.extensions?.code)).toEqual(['BAD_USER_INPUT']);
      expect(fake.calls).toEqual([]);
    });
  });

  describe('detail', () => {
    it('returns a Pokémon with its species details', async () => {
      await start();
      const res = await gql(DETAIL, { name: 'Cloudseal' });
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data!.pokemon).toEqual({
        id: 7,
        name: 'cloudseal',
        order: 7,
        height: 4,
        weight: 51,
        types: ['forest'],
        abilities: ['canopy-cover'],
        moves: ['leaf-pounce'],
        stats: [{ name: 'hp', baseStat: 67 }],
        species: {
          id: 7,
          name: 'cloudseal',
          evolutionChainId: 4,
          names: [
            { language: 'en', name: 'Cloudseal' },
            { language: 'de', name: 'cloudseal (de)' }
          ]
        }
      });
    });

    it('returns null without errors for an unknown Pokémon', async () => {
      await start();
      const res = await gql(DETAIL, { name: 'nobody' });
      expect(res.body).toEqual({ data: { pokemon: null } });
    });

    it('rejects an invalid name as BAD_USER_INPUT without calling upstream', async () => {
      await start();
      const res = await gql(DETAIL, { name: '../secret' });
      expect(res.body.data).toEqual({ pokemon: null });
      expect(res.body.errors!.map((e) => [e.path, e.extensions?.code])).toEqual([[['pokemon'], 'BAD_USER_INPUT']]);
      expect(fake.calls).toEqual([]);
    });
  });

  describe('several Pokémon by name', () => {
    const CARDS = /* GraphQL */ `
      query Cards($names: [String!]!) {
        pokemons(names: $names) { id name types }
      }
    `;

    it('returns them in the order asked, null for unknown names, reading each once', async () => {
      await start();
      const res = await gql(CARDS, { names: ['cloudseal', 'nobody', 'fernlynx', 'cloudseal'] });
      expect(res.status).toBe(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data!.pokemons).toEqual([
        { id: 7, name: 'cloudseal', types: ['forest'] },
        null,
        { id: 1, name: 'fernlynx', types: ['forest'] },
        { id: 7, name: 'cloudseal', types: ['forest'] }
      ]);
      expect([...fake.calls].sort()).toEqual([`${BASE}pokemon/cloudseal`, `${BASE}pokemon/fernlynx`, `${BASE}pokemon/nobody`]);
    });

    it('accepts numeric ids and upper case like `pokemon(name)`', async () => {
      await start();
      const res = await gql(CARDS, { names: ['Fernlynx'] });
      expect(res.body.data!.pokemons).toEqual([{ id: 1, name: 'fernlynx', types: ['forest'] }]);
    });

    it.each([
      ['more than 50 names', Array.from({ length: 51 }, (_, i) => `creature-${i}`), '`names` takes at most 50 names'],
      ['an invalid name', ['fernlynx', '../secret'], '`names` must be numeric ids or lowercase names (a-z, 0-9, -)']
    ])('rejects %s as BAD_USER_INPUT without calling upstream', async (_label, names, message) => {
      await start();
      const res = await gql(CARDS, { names });
      expect(res.body.data).toBeNull();
      expect(res.body.errors!.map((e) => [e.message, e.path, e.extensions?.code])).toEqual([[message, ['pokemons'], 'BAD_USER_INPUT']]);
      expect(fake.calls).toEqual([]);
    });

    it('returns the others when one read fails, with the error at its index', async () => {
      await start();
      fake.on('pokemon/fernlynx', () => ({ status: 503, data: 'down' }));
      const res = await gql(CARDS, { names: ['cloudseal', 'fernlynx'] });
      expect(res.status).toBe(200);
      expect(res.body.data!.pokemons).toEqual([{ id: 7, name: 'cloudseal', types: ['forest'] }, null]);
      expect(res.body.errors!.map((e) => [e.path, e.extensions?.code])).toEqual([[['pokemons', 1], 'UPSTREAM_UNAVAILABLE']]);
    });

    it('counts up to 50 reads per call, and nested species again, in the read limit', async () => {
      await start();
      const nested = 'query ($n: [String!]!) { a: pokemons(names: $n) { species { id } } b: pokemons(names: $n) { species { id } } c: pokemons(names: $n) { id } }';
      const res = await gql(nested, { n: ['fernlynx'] });
      expect(res.status).toBe(400);
      expect(res.body.errors!.map((e) => e.message)).toEqual([expect.stringContaining('up to 250 upstream reads; the limit is 201')]);
      expect(fake.calls).toEqual([]);
      const literal = await gql('{ a: pokemons(names: ["fernlynx", "cloudseal"]) { species { id } } b: pokemons(names: ["fernlynx"]) { id } }');
      expect(literal.status).toBe(200);
    });
  });

  describe('upstream failures', () => {
    it.each([
      ['UPSTREAM_UNAVAILABLE', () => ({ status: 503, data: 'down' })],
      ['UPSTREAM_RATE_LIMITED', () => ({ status: 429, data: '', retryAfter: '9' })],
      ['UPSTREAM_MALFORMED', () => ({ status: 200, data: { id: 'x' } })]
    ])('reports %s when the Pokémon read fails', async (code, answer) => {
      await start();
      fake.on('pokemon/cloudseal', answer);
      const res = await gql(DETAIL, { name: 'cloudseal' });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ pokemon: null });
      expect(res.body.errors!.map((e) => [e.path, e.extensions?.code])).toEqual([[['pokemon'], code]]);
    });

    it('reports UPSTREAM_TIMEOUT when the upstream does not answer in time', async () => {
      await start({ UPSTREAM_TIMEOUT_MS: '20' });
      const { UpstreamTimeoutError } = await import('../src/upstream/upstream-http');
      fake.on('pokemon-species?limit=3&offset=0', () => {
        throw new UpstreamTimeoutError(`${BASE}pokemon-species?limit=3&offset=0`, 20);
      });
      const res = await gql(CATALOG, { first: 3 });
      expect(res.body.data).toBeNull();
      expect(res.body.errors!.map((e) => [e.path, e.extensions?.code])).toEqual([[['species'], 'UPSTREAM_TIMEOUT']]);
    });

    it('returns the Pokémon with a null species and an error when only the species read fails', async () => {
      await start();
      fake.on('pokemon-species/cloudseal', () => ({ status: 503, data: 'down' }));
      const res = await gql(DETAIL, { name: 'cloudseal' });
      expect(res.body.data!.pokemon).toMatchObject({ name: 'cloudseal', types: ['forest'], species: null });
      expect(res.body.errors!.map((e) => [e.path, e.extensions?.code])).toEqual([[['pokemon', 'species'], 'UPSTREAM_UNAVAILABLE']]);
    });

    it('treats a Pokémon without the numbers the schema promises as malformed', async () => {
      await start();
      const { height: _height, ...withoutHeight } = pokemonBody('cloudseal', 7);
      fake.on('pokemon/cloudseal', withoutHeight);
      const res = await gql(DETAIL, { name: 'cloudseal' });
      expect(res.body.errors!.map((e) => [e.path, e.extensions?.code])).toEqual([[['pokemon'], 'UPSTREAM_MALFORMED']]);
    });

    it('hides internal error details', async () => {
      await start();
      fake.on('pokemon/cloudseal', () => ({
        get status(): number {
          throw new Error('secret internal detail');
        },
        data: null
      }));
      const res = await gql(DETAIL, { name: 'cloudseal' });
      expect(JSON.stringify(res.body)).not.toContain('secret');
      expect(res.body.errors!.map((e) => [e.message, e.extensions?.code])).toEqual([['Internal server error', 'INTERNAL_SERVER_ERROR']]);
    });
  });

  describe('request errors', () => {
    it.each([
      ['a missing query', undefined],
      ['a syntax error', '{ species(first: 2) { edges '],
      ['an unknown field', '{ species { nope } }'],
      ['more than five root fields (aliases fan out upstream reads)', `{ ${[1, 2, 3, 4, 5, 6].map((i) => `p${i}: pokemon(name: "fernlynx") { id }`).join(' ')} }`]
    ])('answers %s with 400 and no upstream call', async (_label, query) => {
      await start();
      const res = await gql(query);
      expect(res.status).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.errors!.length).toBeGreaterThan(0);
      expect(res.body.data).toBeUndefined();
      expect(fake.calls).toEqual([]);
    });
  });

  describe('query limits', () => {
    const nest = (levels: number): string =>
      Array.from({ length: levels }).reduce<string>((inner) => `fields { type { ${inner} } }`, 'name');

    it('rejects queries nested more than 10 levels deep, introspection included', async () => {
      await start();
      const res = await gql(`{ __schema { types { ${nest(5)} } } }`);
      expect(res.status).toBe(400);
      // graphql-js adds its own introspection-depth error; ours applies to every field.
      expect(res.body.errors!.map((e) => e.message)).toContainEqual(expect.stringMatching(/nested 13 levels deep; the limit is 10/));
    });

    it('allows the deepest query the schema itself offers', async () => {
      await start();
      const res = await gql('{ species(first: 1) { edges { node { pokemon { species { names { language name } } } } } } }');
      expect(res.status).toBe(200);
      expect(res.body.errors).toBeUndefined();
    });

    it('allows a full page with nested Pokémon and species (201 upstream reads)', async () => {
      await start();
      const res = await gql('{ species(first: 100) { edges { node { pokemon { species { id } } } } } }');
      expect(res.status).toBe(200);
    });

    it.each([
      ['two full pages with nested reads', '{ a: species(first: 100) { edges { node { pokemon { id } } } } b: species(first: 100, offset: 100) { edges { node { pokemon { id } } } } }', 202],
      ['a page size taken from a variable counts as the maximum', 'query ($n: Int) { a: species(first: $n) { edges { node { pokemon { species { id } } } } } b: pokemon(name: "x") { id } }', 202]
    ])('rejects %s before any upstream read', async (_label, query, cost) => {
      await start();
      const res = await gql(query, { n: 1 });
      expect(res.status).toBe(400);
      expect(res.body.errors!.map((e) => e.message)).toEqual([expect.stringContaining(`up to ${cost} upstream reads; the limit is 201`)]);
      expect(fake.calls).toEqual([]);
    });
  });

  describe('read budget: a query is charged what it can cost upstream, not one request', () => {
    const MANY = /* GraphQL */ `
      query Many($names: [String!]!) {
        pokemons(names: $names) { name }
      }
    `;

    it('charges each query its worst-case upstream reads (a list of names counts 50)', async () => {
      await start({ READ_BUDGET: '120', RATE_LIMIT_WINDOW_MS: '60000' });
      expect((await gql(MANY, { names: ['fernlynx'] })).status).toBe(200);
      expect((await gql(MANY, { names: ['thornlynx'] })).status).toBe(200);
      const limited = await gql(MANY, { names: ['embermoth'] });
      expect([limited.status, limited.headers['cache-control']]).toEqual([429, 'no-store']);
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      expect(limited.body.errors?.[0].message).toMatch(/read budget/i);
      // A cheap query still fits in what is left.
      expect((await gql(CATALOG, { first: 1 })).status).toBe(200);
    });

    it('keeps a separate read budget for each client', async () => {
      await start({ READ_BUDGET: '60', RATE_LIMIT_WINDOW_MS: '60000' });
      expect((await gql(MANY, { names: ['fernlynx'] }, '10.0.0.1')).status).toBe(200);
      expect((await gql(MANY, { names: ['fernlynx'] }, '10.0.0.1')).status).toBe(429);
      expect((await gql(MANY, { names: ['fernlynx'] }, '10.0.0.2')).status).toBe(200);
    });
  });

  it('caps upstream reads across all clients, so one server can never flood PokeAPI', async () => {
    await start({ UPSTREAM_BUDGET: '3', UPSTREAM_BUDGET_WINDOW_MS: '60000' });
    const res = await gql(`{ pokemons(names: ["fernlynx", "thornlynx", "embermoth", "cinderwing", "ripplet"]) { name } }`);
    expect(fake.calls.length).toBeLessThanOrEqual(3);
    expect(res.body.errors?.map((e) => e.extensions?.code)).toContain('UPSTREAM_RATE_LIMITED');
  });

  it('remembers briefly that a name does not exist, so repeats do not reach PokeAPI', async () => {
    await start();
    const query = `{ pokemons(names: ["nosuchthing"]) { name } }`;
    await gql(query);
    await gql(query, undefined, '10.0.0.3');
    expect(fake.calls.filter((url) => url.endsWith('/nosuchthing'))).toHaveLength(1);
  });

  it('counts GraphQL requests in the per-client rate-limit budget', async () => {
    await start({ RATE_LIMIT: '2', RATE_LIMIT_WINDOW_MS: '60000' });
    expect((await gql(CATALOG, { first: 1 })).status).toBe(200);
    expect((await gql(CATALOG, { first: 1 })).status).toBe(200);
    const limited = await gql(CATALOG, { first: 1 });
    expect([limited.status, limited.headers['cache-control']]).toEqual([429, 'no-store']);
  });
});
