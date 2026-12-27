/**
 * The Pokédex as an MCP server: five read-only tools that mirror the app's
 * agent mode (search, describe, species details, compare, drops nearby). Every
 * tool calls the GraphQL gateway through a Gateway, so the server holds no
 * catalogue of its own and changes nothing anywhere.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  ASK,
  bestIndexes,
  COMPARE_MAX,
  DESCRIBE,
  distanceText,
  DROPS_NEARBY,
  fieldError,
  normaliseNames,
  POKEMON_DETAIL,
  SPECIES_NAME,
  timeLeftText,
  toDataError,
  type GraphQLResult,
  type SearchFilterInput
} from '@pokedex/core';
import { COMPARE_STATS, type Gateway } from './gateway';

export const TOOL_NAMES = [
  'search_creatures',
  'describe_creature',
  'get_species',
  'compare_species',
  'drops_nearby'
] as const;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const STAT_ORDER = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'];

/** A failed call, in one line the model can act on. */
const failure = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] });
const success = (data: Record<string, unknown>): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(data) }],
  structuredContent: data
});

/** The data, or the first field error as a DataError (kind: message). */
function unwrap<T>(result: GraphQLResult<T>): T {
  if (result.errors.length || !result.data) throw fieldError(result.errors[0] ?? { message: 'empty answer' });
  return result.data;
}

/** Runs a tool body; gateway and transport failures become tool errors, not protocol errors. */
const guarded =
  <A>(body: (args: A) => Promise<CallToolResult>) =>
  async (args: A): Promise<CallToolResult> => {
    try {
      return await body(args);
    } catch (error) {
      const e = toDataError(error);
      return failure(`${e.kind}: ${e.message}`);
    }
  };

/**
 * A filter that sets only the types. Fields left undefined are dropped from
 * the request, and the gateway keeps what the question said for them.
 */
const onlyTypes = (types: string[]): SearchFilterInput => ({
  types,
  ability: undefined,
  evolvesFrom: undefined,
  evolvesInto: undefined,
  evolvesWithItem: undefined,
  minStats: undefined,
  move: undefined,
  names: undefined,
  sortBy: undefined
});

const speciesName = z
  .string()
  .min(1)
  .max(64)
  .describe('Lower-case species name or catalogue number, e.g. "bulbasaur" or "1"');

export function createPokedexServer({ gateway, version = '0.1.0' }: { gateway: Gateway; version?: string }): McpServer {
  const server = new McpServer(
    { name: 'pokedex', version },
    {
      instructions:
        'Read-only Pokédex tools. Use search_creatures for questions about types, moves, stats or evolutions; ' +
        'describe_creature when the person describes how a creature looks; get_species for one named creature; ' +
        'compare_species for two or three named creatures; drops_nearby for what dropped near a latitude/longitude. ' +
        'Nothing here can catch, change or delete anything.'
    }
  );

  server.registerTool(
    'search_creatures',
    {
      title: 'Search creatures',
      description:
        'Natural-language search over the catalogue: types, moves, abilities, stats, evolutions, misspelled names ' +
        '("fast water creatures", "what evolves from eevee"). Returns the best matches and how the question was understood.',
      inputSchema: {
        query: z.string().min(1).max(200).describe('The question in plain words'),
        types: z
          .array(z.string().min(1).max(20))
          .max(2)
          .optional()
          .describe('Only creatures with all of these types (at most two), e.g. ["water"]'),
        limit: z.number().int().min(1).max(30).optional().describe('Most results to return (default 5)')
      },
      outputSchema: {
        hits: z.array(z.object({ id: z.number().nullable(), name: z.string(), why: z.array(z.string()) })),
        filter: z.object({
          types: z.array(z.string()),
          move: z.string().nullable(),
          ability: z.string().nullable(),
          sortBy: z.string().nullable(),
          evolvesFrom: z.string().nullable(),
          evolvesInto: z.string().nullable()
        }),
        traceId: z.string()
      },
      annotations: READ_ONLY
    },
    guarded(async ({ query, types, limit }) => {
      const { search } = unwrap(
        await gateway.request(ASK, {
          q: query,
          first: limit ?? 5,
          filter: types?.length ? onlyTypes(types.map((t) => t.toLowerCase())) : undefined,
          answer: false
        })
      );
      const f = search.filter;
      return success({
        hits: search.hits.map(({ id, name, why }) => ({ id, name, why })),
        filter: {
          types: f.types,
          move: f.move,
          ability: f.ability,
          sortBy: f.sortBy,
          evolvesFrom: f.evolvesFrom,
          evolvesInto: f.evolvesInto
        },
        traceId: search.traceId
      });
    })
  );

  server.registerTool(
    'describe_creature',
    {
      title: 'Find a creature by its looks',
      description:
        'Find creatures from a description of how they look ("small yellow fox with a curly tail"). ' +
        'Returns the closest matches with their descriptions, and a short answer when the gateway has a local model.',
      inputSchema: {
        description: z.string().min(1).max(200).describe('What the creature looks like'),
        limit: z.number().int().min(1).max(30).optional().describe('Most results to return (default 5)')
      },
      outputSchema: {
        hits: z.array(z.object({ id: z.number(), name: z.string(), description: z.string() })),
        answer: z.object({ text: z.string(), cited: z.array(z.string()) }).nullable(),
        answerStatus: z.string(),
        source: z.string()
      },
      annotations: READ_ONLY
    },
    guarded(async ({ description, limit }) => {
      const { describe } = unwrap(await gateway.request(DESCRIBE, { q: description, first: limit ?? 5 }));
      return success({
        hits: describe.hits.map(({ id, name, description }) => ({ id, name, description })),
        answer: describe.answer ? { text: describe.answer.text, cited: describe.answer.cited } : null,
        answerStatus: describe.answerStatus,
        source: describe.source
      });
    })
  );

  server.registerTool(
    'get_species',
    {
      title: 'Species details',
      description:
        'One creature by name or catalogue number: types, abilities, base stats, height, weight, moves and its name in other languages.',
      inputSchema: { name: speciesName },
      outputSchema: {
        id: z.number(),
        name: z.string(),
        types: z.array(z.string()),
        abilities: z.array(z.string()),
        stats: z.record(z.string(), z.number()),
        height: z.number(),
        weight: z.number(),
        moves: z.array(z.string()),
        moveCount: z.number(),
        names: z.array(z.object({ language: z.string(), name: z.string() })),
        evolutionChainId: z.number().nullable()
      },
      annotations: READ_ONLY
    },
    guarded(async ({ name }) => {
      const key = name.trim().toLowerCase();
      if (!SPECIES_NAME.test(key)) return failure(`No creature named "${name}".`);
      const { pokemon } = unwrap(await gateway.request(POKEMON_DETAIL, { name: key }));
      if (!pokemon) return failure(`No creature named "${name}".`);
      return success({
        id: pokemon.id,
        name: pokemon.name,
        types: pokemon.types,
        abilities: pokemon.abilities,
        stats: Object.fromEntries(pokemon.stats.map((s) => [s.name, s.baseStat])),
        height: pokemon.height,
        weight: pokemon.weight,
        // The first 20 moves; some creatures learn over a hundred.
        moves: pokemon.moves.slice(0, 20),
        moveCount: pokemon.moves.length,
        names: pokemon.species?.names ?? [],
        evolutionChainId: pokemon.species?.evolutionChainId ?? null
      });
    })
  );

  server.registerTool(
    'compare_species',
    {
      title: 'Compare species',
      description: `Two or three creatures side by side: every base stat, height and weight, and which one is higher on each.`,
      inputSchema: {
        names: z
          .array(speciesName)
          .min(2)
          .max(COMPARE_MAX)
          .describe('Two or three species names, e.g. ["pikachu", "raichu"]')
      },
      outputSchema: {
        names: z.array(z.string()),
        stats: z.record(z.string(), z.record(z.string(), z.number())),
        higher: z.record(z.string(), z.array(z.string()))
      },
      annotations: READ_ONLY
    },
    guarded(async ({ names }) => {
      const wanted = normaliseNames(names);
      const { pokemons } = unwrap(await gateway.request(COMPARE_STATS, { names: wanted }));
      const found = pokemons.filter((p): p is NonNullable<typeof p> => p !== null);
      const missing = wanted.filter((_, i) => !pokemons[i]);
      if (found.length < 2)
        return failure(
          `Name two creatures that exist to compare${missing.length ? ` (not found: ${missing.join(', ')})` : ''}.`
        );
      const rows: Record<string, number[]> = {};
      for (const stat of STAT_ORDER)
        rows[stat] = found.map((p) => p.stats.find((s) => s.name === stat)?.baseStat ?? Number.NaN);
      rows.height = found.map((p) => p.height);
      rows.weight = found.map((p) => p.weight);
      const stats: Record<string, Record<string, number>> = {};
      const higher: Record<string, string[]> = {};
      for (const [stat, values] of Object.entries(rows)) {
        stats[stat] = Object.fromEntries(
          found.flatMap((p, i) => (Number.isNaN(values[i]) ? [] : [[p.name, values[i]]]))
        );
        higher[stat] = bestIndexes(values.map((v) => (Number.isNaN(v) ? undefined : v))).map((i) => found[i].name);
      }
      return success({ names: found.map((p) => p.name), stats, higher });
    })
  );

  server.registerTool(
    'drops_nearby',
    {
      title: 'Drops nearby',
      description:
        'Creatures that dropped near a place in the current 15-minute window, nearest first, with distance, direction and time left. ' +
        'Read-only: it cannot catch anything. The coordinates are passed to the drops service and not stored.',
      inputSchema: {
        lat: z.number().min(-90).max(90).describe('Latitude in degrees'),
        lng: z.number().min(-180).max(180).describe('Longitude in degrees')
      },
      outputSchema: {
        drops: z.array(
          z.object({
            species: z.string(),
            speciesId: z.number(),
            distanceM: z.number(),
            distance: z.string(),
            direction: z.string(),
            inRange: z.boolean(),
            timeLeft: z.string()
          })
        )
      },
      annotations: READ_ONLY
    },
    guarded(async ({ lat, lng }) => {
      const { dropsNearby } = unwrap(await gateway.request(DROPS_NEARBY, { lat, lng }));
      return success({
        drops: dropsNearby.drops.map((d) => ({
          species: d.species,
          speciesId: d.speciesId,
          distanceM: d.distanceM,
          distance: distanceText(d.distanceM),
          direction: d.direction,
          inRange: d.inRange,
          timeLeft: timeLeftText(d.expiresAt - dropsNearby.now)
        }))
      });
    })
  );

  return server;
}
