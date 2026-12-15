import { UpstreamHttp, UpstreamResponse } from '../src/upstream/upstream-http';

export const BASE = 'http://upstream.test/api/v2/';

/** Minimal PokeAPI-shaped bodies for original test creatures. */
export const bodies = {
  pokemon: {
    id: 1,
    name: 'fernlynx',
    height: 4,
    weight: 51,
    order: 1,
    stats: [{ base_stat: 67, effort: 0, stat: { name: 'hp', url: `${BASE}stat/1/` } }],
    abilities: [{ ability: { name: 'canopy-cover', url: `${BASE}ability/1/` }, is_hidden: false, slot: 1 }],
    types: [{ slot: 1, type: { name: 'forest', url: `${BASE}type/1/` } }],
    moves: [{ move: { name: 'leaf-pounce', url: `${BASE}move/1/` } }],
    sprites: { front_default: null, other: {} }
  },
  species: {
    id: 1,
    name: 'fernlynx',
    names: [{ language: { name: 'en', url: `${BASE}language/9/` }, name: 'Fernlynx' }],
    evolution_chain: { url: `${BASE}evolution-chain/1/` }
  },
  speciesList: {
    count: 2,
    next: null,
    previous: null,
    results: [
      { name: 'fernlynx', url: `${BASE}pokemon-species/1/` },
      { name: 'embermoth', url: `${BASE}pokemon-species/14/` }
    ]
  },
  move: {
    name: 'leaf-pounce',
    power: 55,
    effect_entries: [{ effect: 'Springs from cover.' }],
    learned_by_pokemon: [{ name: 'fernlynx', url: `${BASE}pokemon/1/` }]
  },
  evolutionChain: {
    id: 1,
    chain: {
      species: { name: 'fernlynx', url: `${BASE}pokemon-species/1/` },
      evolves_to: [{ species: { name: 'thornlynx', url: `${BASE}pokemon-species/2/` }, evolves_to: [] }]
    }
  },
  languages: { count: 1, next: null, previous: null, results: [{ name: 'en', url: `${BASE}language/9/` }] }
};

type Handler = () => Promise<UpstreamResponse> | UpstreamResponse;

/** In-memory upstream: records every URL requested; unknown URLs answer 404. */
export class FakeUpstream implements UpstreamHttp {
  readonly calls: string[] = [];

  private readonly routes = new Map<string, Handler>();

  on(path: string, handler: Handler | unknown): this {
    this.routes.set(
      `${BASE}${path}`,
      typeof handler === 'function' ? (handler as Handler) : () => ({ status: 200, data: handler })
    );
    return this;
  }

  async get(url: string): Promise<UpstreamResponse> {
    this.calls.push(url);
    const handler = this.routes.get(url);
    return handler ? handler() : { status: 404, data: 'Not Found' };
  }
}

export const withAllFixtures = (fake: FakeUpstream): FakeUpstream =>
  fake
    .on('pokemon/fernlynx', bodies.pokemon)
    .on('pokemon/1', bodies.pokemon)
    .on('pokemon-species/fernlynx', bodies.species)
    .on('pokemon-species?limit=1200&offset=0', bodies.speciesList)
    .on('move/leaf-pounce', bodies.move)
    .on('evolution-chain/1', bodies.evolutionChain)
    .on('language?limit=100', bodies.languages);
