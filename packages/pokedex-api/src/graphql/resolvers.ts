import { PokeApiClient } from '../upstream/pokeapi.client';
import { SearchClient, type SearchRefine } from '../search/search.client';
import { DropsClient } from '../drops/drops.client';
import { badInput } from './errors';
import { KEY, Loaders } from './loaders';
import type { Json } from '../json';


/** Per-request context handed to every resolver. */
export interface GraphQLContext {
  client: PokeApiClient;
  loaders: Loaders;
  search: SearchClient;
  drops: DropsClient;
  /** The request's W3C traceparent header, if any. */
  traceparent?: string;
}

const STATS = new Set(['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed', 'height', 'weight']);
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The edited filter: known stats, sane numbers, catalogue-shaped names. */
function checkRefine(f: SearchRefine) {
  if (f.types && (f.types.length > 2 || !f.types.every((t) => NAME.test(t)))) throw badInput('`filter.types` takes at most two type names');
  for (const s of f.minStats ?? []) {
    if (!STATS.has(s.name) || !Number.isInteger(s.value) || s.value < 1 || s.value > 999) throw badInput('`filter.minStats` needs a known stat and a value from 1 to 999');
  }
  if (f.sortBy != null && !STATS.has(f.sortBy)) throw badInput('`filter.sortBy` must be a known stat');
  for (const n of [...(f.names ?? []), f.move, f.ability, f.evolvesFrom, f.evolvesInto]) {
    if (n != null && !NAME.test(n)) throw badInput('Names in `filter` are lowercase words joined by hyphens');
  }
}

const MAX_PAGE = 100;

const checkLocation = (lat: number, lng: number) => {
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) throw badInput('`lat` must be -90..90 and `lng` -180..180');
};
/** Most names one `pokemons` call takes; see limits.ts. */
export const MAX_NAMES = 50;
const MAX_OFFSET = 100000;
const CURSOR_PREFIX = 'species:';

const idFromUrl = (url: string): number | null => {
  const match = /\/(\d+)\/?$/.exec(url);
  return match ? Number(match[1]) : null;
};

/** Opaque cursor for the species at `offset`. */
export const encodeCursor = (offset: number): string => Buffer.from(`${CURSOR_PREFIX}${offset}`).toString('base64url');

const decodeCursor = (cursor: string): number => {
  const raw = Buffer.from(cursor, 'base64url').toString();
  const offset = raw.startsWith(CURSOR_PREFIX) ? Number(raw.slice(CURSOR_PREFIX.length)) : NaN;
  if (!Number.isInteger(offset) || offset < 0 || offset >= MAX_OFFSET) throw badInput('`after` is not a cursor from this API');
  return offset;
};

/** Batched reads; a resource that does not exist resolves to null. */
const pokemonByName = (ctx: GraphQLContext, name: string) => ctx.loaders.pokemon.load(name);
const speciesByName = (ctx: GraphQLContext, name: string) => ctx.loaders.species.load(name);

interface SpeciesArgs {
  first?: number | null;
  after?: string | null;
  offset?: number | null;
}

/** Field resolvers by type name; fields not listed read the property of the same name. */
export const resolvers = {
  Query: {
    async species(_: unknown, args: SpeciesArgs, ctx: GraphQLContext) {
      const first = args.first ?? 20;
      if (!Number.isInteger(first) || first < 1 || first > MAX_PAGE) throw badInput(`\`first\` must be from 1 to ${MAX_PAGE}`);
      if (args.after != null && args.offset != null) throw badInput('Use either `after` or `offset`, not both');
      const offset = args.after != null ? decodeCursor(args.after) + 1 : (args.offset ?? 0);
      if (offset < 0 || offset > MAX_OFFSET) throw badInput(`\`offset\` must be from 0 to ${MAX_OFFSET}`);

      const list = (await ctx.client.fetch('pokemon-species-list', `pokemon-species?limit=${first}&offset=${offset}`)) as Json;
      const results: Json[] = list.results;
      const totalCount = typeof list.count === 'number' ? list.count : offset + results.length;
      const edges = results.map((entry, i) => ({
        cursor: encodeCursor(offset + i),
        node: { id: idFromUrl(entry.url), name: entry.name }
      }));
      return {
        totalCount,
        edges,
        pageInfo: { hasNextPage: offset + results.length < totalCount, endCursor: edges.length ? edges[edges.length - 1].cursor : null }
      };
    },

    async pokemon(_: unknown, args: { name: string }, ctx: GraphQLContext) {
      const key = args.name.toLowerCase();
      if (!KEY.test(key)) throw badInput('`name` must be a numeric id or a lowercase name (a-z, 0-9, -)');
      return pokemonByName(ctx, key);
    },

    search(
      _: unknown,
      args: { q: string; first?: number | null; filter?: SearchRefine | null; answer?: boolean | null },
      ctx: GraphQLContext
    ) {
      const q = args.q.trim();
      const first = args.first ?? 10;
      if (q.length < 1 || q.length > 200) throw badInput('`q` must be 1 to 200 characters');
      if (!Number.isInteger(first) || first < 1 || first > 30) throw badInput('`first` must be from 1 to 30');
      if (args.filter) checkRefine(args.filter);
      return ctx.search.search(q, first, ctx.traceparent, { filter: args.filter, answer: Boolean(args.answer) });
    },

    dropsNearby(_: unknown, args: { lat: number; lng: number }, ctx: GraphQLContext) {
      checkLocation(args.lat, args.lng);
      return ctx.drops.nearby(args.lat, args.lng, ctx.traceparent);
    },

    describe(_: unknown, args: { q: string; first?: number | null; answer?: boolean | null }, ctx: GraphQLContext) {
      const q = args.q.trim();
      const first = args.first ?? 10;
      if (q.length < 1 || q.length > 200) throw badInput('`q` must be 1 to 200 characters');
      if (!Number.isInteger(first) || first < 1 || first > 30) throw badInput('`first` must be from 1 to 30');
      return ctx.search.describe(q, first, args.answer ?? true, ctx.traceparent);
    },

    pokemons(_: unknown, args: { names: string[] }, ctx: GraphQLContext) {
      if (args.names.length > MAX_NAMES) throw badInput(`\`names\` takes at most ${MAX_NAMES} names`);
      const keys = args.names.map((name) => name.toLowerCase());
      if (!keys.every((key) => KEY.test(key))) throw badInput('`names` must be numeric ids or lowercase names (a-z, 0-9, -)');
      // One promise per item: a failed read nulls only its own index.
      return keys.map((key) => pokemonByName(ctx, key));
    }
  },

  Mutation: {
    catchDrop(_: unknown, args: { dropId: string; lat: number; lng: number; device: string }, ctx: GraphQLContext) {
      checkLocation(args.lat, args.lng);
      if (!/^[0-9a-f]{15}-\d{1,12}-\d$/.test(args.dropId)) throw badInput('`dropId` is not a drop id');
      if (!/^[A-Za-z0-9-]{16,128}$/.test(args.device)) throw badInput('`device` must be 16 to 128 letters, digits or dashes');
      return ctx.drops.catchDrop(args.dropId, args.lat, args.lng, args.device, ctx.traceparent);
    }
  },

  Species: {
    pokemon: (species: Json, _: unknown, ctx: GraphQLContext) => pokemonByName(ctx, species.name)
  },

  Pokemon: {
    types: (p: Json) => p.types.map((t: Json) => t.type.name),
    abilities: (p: Json) => p.abilities.map((a: Json) => a.ability.name),
    moves: (p: Json) => p.moves.map((m: Json) => m.move.name),
    stats: (p: Json) => p.stats.map((s: Json) => ({ name: s.stat.name, baseStat: s.base_stat })),
    species: (p: Json, _: unknown, ctx: GraphQLContext) => speciesByName(ctx, p.species?.name ?? p.name)
  },

  SpeciesDetail: {
    names: (s: Json) => s.names.map((n: Json) => ({ language: n.language.name, name: n.name })),
    evolutionChainId: (s: Json) => (s.evolution_chain?.url ? idFromUrl(s.evolution_chain.url) : null)
  }
};
