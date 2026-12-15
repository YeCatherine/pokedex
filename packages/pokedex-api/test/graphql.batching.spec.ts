import type { INestApplication } from '@nestjs/common';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import { createLoaders } from '../src/graphql/loaders';
import { PokeApiClient } from '../src/upstream/pokeapi.client';
import { UpstreamResponse } from '../src/upstream/upstream-http';
import { BASE, bodies, FakeUpstream } from './fake-upstream';
import { graphqlClient } from './graphql-client';

const NAMES = Array.from({ length: 23 }, (_, i) => `creature-${i + 1}`);

/** Fake upstream whose Pokémon reads take a few ms and record how many overlap. */
const slowUpstream = () => {
  const fake = new FakeUpstream();
  const stats = { inFlight: 0, maxInFlight: 0 };
  const slow = (data: unknown) => async (): Promise<UpstreamResponse> => {
    stats.inFlight += 1;
    stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    stats.inFlight -= 1;
    return { status: 200, data };
  };
  NAMES.forEach((name, i) => fake.on(`pokemon/${name}`, slow({ ...bodies.pokemon, id: i + 1, name })));
  fake.on(`pokemon-species?limit=${NAMES.length}&offset=0`, {
    count: NAMES.length,
    next: null,
    previous: null,
    results: NAMES.map((name, i) => ({ name, url: `${BASE}pokemon-species/${i + 1}/` }))
  });
  return { fake, stats };
};

describe('batched Pokémon reads', () => {
  it('never hands a batch more than maxBatchSize keys and never runs more reads at once', async () => {
    const { fake, stats } = slowUpstream();
    const client = new PokeApiClient(loadConfig({ POKEAPI_UPSTREAM_URL: BASE }), fake);
    const batches: number[] = [];
    const loaders = createLoaders(client, { maxBatchSize: 4, onBatch: (size) => batches.push(size) });

    const results = await Promise.all(NAMES.map((name) => loaders.pokemon.load(name)));

    expect(results.map((p) => p?.name)).toEqual(NAMES);
    expect(batches).toEqual([4, 4, 4, 4, 4, 3]);
    expect(Math.max(...batches)).toBeLessThanOrEqual(4);
    expect(stats.maxInFlight).toBe(4);
    expect(fake.calls).toHaveLength(NAMES.length);
  });

  it('reads a repeated key once per request', async () => {
    const { fake } = slowUpstream();
    const client = new PokeApiClient(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, CACHE_TTL_MS: '0' }), fake);
    const loaders = createLoaders(client, { maxBatchSize: 10 });
    await Promise.all([loaders.pokemon.load('creature-1'), loaders.pokemon.load('creature-1'), loaders.pokemon.load('creature-2')]);
    expect(fake.calls).toEqual([`${BASE}pokemon/creature-1`, `${BASE}pokemon/creature-2`]);
  });

  it('resolves a missing key to null and a failed key to its own error', async () => {
    const { fake } = slowUpstream();
    fake.on('pokemon/creature-2', () => ({ status: 503, data: 'down' }));
    const client = new PokeApiClient(loadConfig({ POKEAPI_UPSTREAM_URL: BASE }), fake);
    const loaders = createLoaders(client, { maxBatchSize: 10 });
    const [ok, failed, missing] = await Promise.allSettled([
      loaders.pokemon.load('creature-1'),
      loaders.pokemon.load('creature-2'),
      loaders.pokemon.load('nobody')
    ]);
    expect(ok).toMatchObject({ status: 'fulfilled', value: { name: 'creature-1' } });
    expect(failed).toMatchObject({ status: 'rejected', reason: { kind: 'unavailable' } });
    expect(missing).toEqual({ status: 'fulfilled', value: null });
  });
});

describe('keys taken from upstream bodies', () => {
  it('never puts an invalid upstream name into an upstream path', async () => {
    const { fake } = slowUpstream();
    const client = new PokeApiClient(loadConfig({ POKEAPI_UPSTREAM_URL: BASE }), fake);
    const loaders = createLoaders(client, { maxBatchSize: 10 });
    const [bad, good] = await Promise.allSettled([loaders.pokemon.load('../language/1'), loaders.pokemon.load('creature-1')]);
    expect(bad).toMatchObject({ status: 'rejected', reason: { kind: 'malformed' } });
    expect(good).toMatchObject({ status: 'fulfilled', value: { name: 'creature-1' } });
    expect(fake.calls).toEqual([`${BASE}pokemon/creature-1`]);
  });
});

describe('catalog with nested Pokémon over HTTP', () => {
  let app: INestApplication;

  afterEach(async () => {
    await app?.close();
  });

  const QUERY = `{ species(first: ${NAMES.length}) { edges { node { name pokemon { id name } } } } }`;

  it('keeps upstream concurrency within GRAPHQL_BATCH_SIZE for one request', async () => {
    const { fake, stats } = slowUpstream();
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, GRAPHQL_BATCH_SIZE: '3' }), fake);
    await app.init();
    const res = await graphqlClient(app)(QUERY);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data!.species.edges.map((e: any) => e.node.pokemon.name)).toEqual(NAMES);
    expect(stats.maxInFlight).toBe(3);
  });

  it('scopes loaders to one request: a second request reads again', async () => {
    const { fake } = slowUpstream();
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, CACHE_TTL_MS: '0' }), fake);
    await app.init();
    const gql = graphqlClient(app);
    const query = '{ a: pokemon(name: "creature-1") { id } b: pokemon(name: "creature-1") { name } }';
    await gql(query);
    expect(fake.calls).toEqual([`${BASE}pokemon/creature-1`]); // deduplicated within the request
    await gql(query);
    expect(fake.calls).toEqual([`${BASE}pokemon/creature-1`, `${BASE}pokemon/creature-1`]); // not memoised across requests
  });

  it('returns the other nodes when one nested read fails', async () => {
    const { fake } = slowUpstream();
    fake.on('pokemon/creature-5', () => ({ status: 503, data: 'down' }));
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE }), fake);
    await app.init();
    const res = await graphqlClient(app)(QUERY);
    const nodes = res.body.data!.species.edges.map((e: any) => e.node);
    expect(nodes[4]).toEqual({ name: 'creature-5', pokemon: null });
    expect(nodes.filter((n: any) => n.pokemon !== null)).toHaveLength(NAMES.length - 1);
    expect(res.body.errors!.map((e) => [e.path, e.extensions?.code])).toEqual([
      [['species', 'edges', 4, 'node', 'pokemon'], 'UPSTREAM_UNAVAILABLE']
    ]);
  });
});
