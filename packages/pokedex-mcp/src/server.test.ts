import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createPokedexServer, TOOL_NAMES } from './server';
import { fixtureGateway } from './fixtures';
import type { Gateway } from './gateway';

const NOW = Date.parse('2026-06-10T16:00:00Z');

async function connect(gateway: Gateway = fixtureGateway({ now: () => NOW })) {
  const server = createPokedexServer({ gateway });
  const client = new Client({ name: 'contract-test', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: { type: string; text?: string }[];
};
const call = async (client: Client, name: string, args: Record<string, unknown>) =>
  (await client.callTool({ name, arguments: args })) as Result;
const text = (r: Result) => r.content.map((c) => c.text ?? '').join('\n');

describe('tool list (schema contract)', () => {
  it('exposes exactly the five read-only tools, named as agreed', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'compare_species',
      'describe_creature',
      'drops_nearby',
      'get_species',
      'search_creatures'
    ]);
    expect([...TOOL_NAMES].sort()).toEqual(tools.map((t) => t.name).sort());
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.annotations?.destructiveHint, tool.name).toBe(false);
      expect(tool.description?.length, tool.name).toBeGreaterThan(20);
      expect(tool.outputSchema, tool.name).toBeDefined();
    }
  });

  it('declares the input fields and their bounds', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    type Schema = { required: string[]; properties: Record<string, Record<string, unknown>> };
    const by = Object.fromEntries(tools.map((t) => [t.name, t.inputSchema as unknown as Schema]));
    expect(by.search_creatures.required).toEqual(['query']);
    expect(by.search_creatures.properties.query).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 200
    });
    expect(by.search_creatures.properties.types).toMatchObject({
      type: 'array',
      maxItems: 2
    });
    expect(by.search_creatures.properties.limit).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 30
    });
    expect(by.describe_creature.required).toEqual(['description']);
    expect(by.get_species.required).toEqual(['name']);
    expect(by.compare_species.properties.names).toMatchObject({
      type: 'array',
      minItems: 2,
      maxItems: 3
    });
    expect(by.drops_nearby.required.sort()).toEqual(['lat', 'lng']);
    expect(by.drops_nearby.properties.lat).toMatchObject({
      minimum: -90,
      maximum: 90
    });
    expect(by.drops_nearby.properties.lng).toMatchObject({
      minimum: -180,
      maximum: 180
    });
  });
});

describe('search_creatures', () => {
  it('finds creatures by words and type', async () => {
    const client = await connect();
    const r = await call(client, 'search_creatures', {
      query: 'leaf cat',
      types: ['forest'],
      limit: 3
    });
    expect(r.isError).toBeFalsy();
    const hits = r.structuredContent!.hits as { name: string; why: string[] }[];
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(3);
    expect(hits[0].name).toBe('fernlynx');
    expect(r.structuredContent!.filter).toMatchObject({ types: ['forest'] });
    expect(JSON.parse(text(r))).toEqual(r.structuredContent);
  });

  it('rejects an empty query', async () => {
    const client = await connect();
    const r = await call(client, 'search_creatures', { query: '' });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/query/);
  });

  it('reports a gateway failure as a tool error, not a crash', async () => {
    const client = await connect({
      request: async () => ({
        data: null,
        errors: [
          {
            message: 'search is down',
            extensions: { code: 'SEARCH_UNAVAILABLE' }
          }
        ]
      })
    });
    const r = await call(client, 'search_creatures', {
      query: 'fast water creatures'
    });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('unavailable: search is down');
  });
});

describe('describe_creature', () => {
  it('finds a creature by its looks', async () => {
    const client = await connect();
    const r = await call(client, 'describe_creature', {
      description: 'small green cat with leaf-shaped ears'
    });
    expect(r.isError).toBeFalsy();
    const hits = r.structuredContent!.hits as {
      name: string;
      description: string;
    }[];
    expect(hits[0].name).toBe('fernlynx');
    expect(hits[0].description).toMatch(/leaf-shaped ears/);
    expect(r.structuredContent!.answerStatus).toBe('off');
  });

  it('rejects a description over 200 characters', async () => {
    const client = await connect();
    const r = await call(client, 'describe_creature', {
      description: 'x'.repeat(201)
    });
    expect(r.isError).toBe(true);
  });
});

describe('get_species', () => {
  it('returns one creature with stats and names', async () => {
    const client = await connect();
    const r = await call(client, 'get_species', { name: 'Fernlynx' });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({
      id: 1,
      name: 'fernlynx',
      types: ['forest', 'earth'],
      stats: {
        hp: 67,
        attack: 84,
        defense: 31,
        'special-attack': 48,
        'special-defense': 65,
        speed: 82
      },
      height: 4,
      weight: 51
    });
    expect(r.structuredContent!.moves).toContain('leaf-pounce');
  });

  it('accepts a numeric id', async () => {
    const client = await connect();
    const r = await call(client, 'get_species', { name: '1' });
    expect(r.structuredContent!.name).toBe('fernlynx');
  });

  it('says so when the creature does not exist', async () => {
    const client = await connect();
    const r = await call(client, 'get_species', { name: 'missingno' });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('No creature named "missingno".');
  });
});

describe('compare_species', () => {
  it('compares two creatures stat by stat and names the higher one', async () => {
    const client = await connect();
    const r = await call(client, 'compare_species', {
      names: ['fernlynx', 'thornlynx']
    });
    expect(r.isError).toBeFalsy();
    const s = r.structuredContent!;
    expect(s.names).toEqual(['fernlynx', 'thornlynx']);
    const stats = s.stats as Record<string, Record<string, number>>;
    expect(stats.hp.fernlynx).toBe(67);
    expect(Object.keys(stats)).toEqual([
      'hp',
      'attack',
      'defense',
      'special-attack',
      'special-defense',
      'speed',
      'height',
      'weight'
    ]);
    const higher = s.higher as Record<string, string[]>;
    const best = stats.speed.fernlynx >= stats.speed.thornlynx ? 'fernlynx' : 'thornlynx';
    expect(higher.speed).toContain(best);
  });

  it('refuses when fewer than two named creatures exist', async () => {
    const client = await connect();
    const r = await call(client, 'compare_species', {
      names: ['fernlynx', 'missingno']
    });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('Name two creatures that exist to compare (not found: missingno).');
  });

  it('rejects one name, or more than three', async () => {
    const client = await connect();
    expect((await call(client, 'compare_species', { names: ['fernlynx'] })).isError).toBe(true);
    expect((await call(client, 'compare_species', { names: ['a', 'b', 'c', 'd'] })).isError).toBe(true);
  });
});

describe('drops_nearby', () => {
  it('lists drops around a place, nearest first, in words', async () => {
    const client = await connect();
    const r = await call(client, 'drops_nearby', {
      lat: 51.5007,
      lng: -0.1246
    });
    expect(r.isError).toBeFalsy();
    const drops = r.structuredContent!.drops as {
      distanceM: number;
      distance: string;
      timeLeft: string;
      species: string;
    }[];
    expect(drops.length).toBeGreaterThan(0);
    const d = drops.map((x) => x.distanceM);
    expect([...d].sort((a, b) => a - b)).toEqual(d);
    expect(drops[0].distance).toMatch(/ (m|km)$/);
    expect(drops[0].timeLeft).toMatch(/left|gone/);
  });

  it('rejects a latitude off the planet', async () => {
    const client = await connect();
    const r = await call(client, 'drops_nearby', { lat: 91, lng: 0 });
    expect(r.isError).toBe(true);
  });
});
