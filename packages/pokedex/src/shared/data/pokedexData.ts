import { GRAPHQL_URL } from '../../config';
import IPokemonData from '../../Types/IPokemonData';
import { getIdFromURL } from './Common';
import { DataError, unreachable } from '@pokedex/core';
import { fieldError, graphqlRequest } from '@pokedex/core';
import PokemonListService from './PokemonListService';
import type { CatalogPageQuery, GraphQLResult, PokemonDetailQuery } from '@pokedex/core';
import { CARD_TYPES, CATALOG_PAGE, POKEMON_DETAIL } from '@pokedex/core';

/**
 * Data access for the catalog and detail pages. With VITE_GRAPHQL_URL
 * set, both come from the pokedex-api GraphQL endpoint; otherwise from the
 * PokeAPI-compatible REST API, as before. Callers get the same shapes and
 * the same DataError kinds either way.
 */

export interface CatalogEntry {
  id: number;
  name: string;
}

export interface PokemonDetail {
  pokemon: IPokemonData;
  /** Null when only the species read failed; see `warnings`. */
  species: IPokemonData | null;
  /** Parts of the page that could not be loaded. */
  warnings: string[];
}

export const SPECIES_WARNING =
  'Species details could not be loaded, so translated names and the evolution chain are missing.';

/** Catalog page size; the API allows up to 100. */
export const CATALOG_PAGE_SIZE = 100;
const MAX_CATALOG_PAGES = 50;

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

// REST ----------------------------------------------------------------------

/** The HTTP status axios attached to a failed request, if any. */
const httpStatus = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } } | null | undefined)?.response?.status;

const restError = (error: unknown): DataError => {
  const status = httpStatus(error);
  // No answer. axios 1.x rejects a browser network error without a
  // `response`; older adapters attached the XHR with status 0, so 0 means no
  // answer too.
  if (!status) return unreachable();
  if (status === 429) return new DataError('rate_limited', 'Too many requests');
  if (status === 504) return new DataError('timeout', 'The data source timed out');
  if (status === 400) return new DataError('bad_request', 'Bad request');
  return new DataError(status >= 500 ? 'unavailable' : 'internal', `HTTP ${status}`);
};

const restCatalog = async (): Promise<CatalogEntry[]> => {
  try {
    const response = await PokemonListService.getAll();
    return response.data.results.map((entry: { name: string; url: string }) => ({
      id: getIdFromURL(entry.url) as number,
      name: entry.name
    }));
  } catch (error) {
    throw restError(error);
  }
};

const restDetail = async (name: string, signal?: AbortSignal): Promise<PokemonDetail | null> => {
  const config = signal ? { signal } : undefined;
  const [pokemon, species] = await Promise.allSettled([
    PokemonListService.get(name, config),
    PokemonListService.getSpecies(name, config)
  ]);
  if (signal?.aborted) throw abortError();
  if (pokemon.status === 'rejected') {
    if (httpStatus(pokemon.reason) === 404) return null;
    throw restError(pokemon.reason);
  }
  const speciesOk = species.status === 'fulfilled';
  return {
    pokemon: pokemon.value.data,
    species: speciesOk ? species.value.data : null,
    warnings: speciesOk ? [] : [SPECIES_WARNING]
  };
};

// GraphQL -------------------------------------------------------------------

const graphqlCatalog = async (url: string): Promise<CatalogEntry[]> => {
  const entries: CatalogEntry[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_CATALOG_PAGES; page += 1) {
    // Annotated: `after` is reassigned from the previous page, which would make the inferred type circular.
    const { data, errors }: GraphQLResult<CatalogPageQuery> = await graphqlRequest(url, CATALOG_PAGE, {
      first: CATALOG_PAGE_SIZE,
      after
    });
    if (!data) throw errors.length ? fieldError(errors[0]) : new DataError('malformed', 'No catalog data');
    entries.push(...data.species.edges.map((edge) => edge.node));
    if (!data.species.pageInfo.hasNextPage || !data.species.pageInfo.endCursor) return entries;
    after = data.species.pageInfo.endCursor;
  }
  return entries;
};

/** GraphQL detail in the REST shapes the page components already render. */
export const toRestShapes = (
  pokemon: NonNullable<PokemonDetailQuery['pokemon']>
): { pokemon: IPokemonData; species: IPokemonData | null } => ({
  pokemon: {
    id: pokemon.id,
    name: pokemon.name,
    order: String(pokemon.order ?? ''),
    height: String(pokemon.height),
    weight: String(pokemon.weight),
    types: pokemon.types.map((name) => ({ type: { name } })),
    abilities: pokemon.abilities.map((name) => ({ ability: { name } })),
    moves: pokemon.moves.map((name) => ({ move: { name } })),
    stats: pokemon.stats.map((s) => ({ stat: { name: s.name }, base_stat: String(s.baseStat) }))
  } as unknown as IPokemonData,
  species: pokemon.species
    ? ({
        id: pokemon.species.id,
        name: pokemon.species.name,
        names: pokemon.species.names.map((n) => ({ language: { name: n.language }, name: n.name })),
        evolution_chain: pokemon.species.evolutionChainId
          ? { url: `evolution-chain/${pokemon.species.evolutionChainId}/` }
          : undefined
      } as unknown as IPokemonData)
    : null
});

const graphqlDetail = async (url: string, name: string, signal?: AbortSignal): Promise<PokemonDetail | null> => {
  const { data, errors } = await graphqlRequest(url, POKEMON_DETAIL, { name }, { signal });
  const pokemonError = errors.find((e) => e.path?.length === 1 && e.path[0] === 'pokemon');
  if (pokemonError || !data)
    throw pokemonError ? fieldError(pokemonError) : new DataError('malformed', 'No detail data');
  if (!data.pokemon) return null;
  const shapes = toRestShapes(data.pokemon);
  const speciesFailed = errors.some((e) => e.path?.[0] === 'pokemon' && e.path?.[1] === 'species');
  return { ...shapes, warnings: speciesFailed ? [SPECIES_WARNING] : [] };
};

// Public --------------------------------------------------------------------

/** Every species in Pokédex order (id and name). */
export const loadCatalog = (): Promise<CatalogEntry[]> => (GRAPHQL_URL ? graphqlCatalog(GRAPHQL_URL) : restCatalog());

/**
 * A Pokémon with its species, or null when it does not exist. With `signal`,
 * the requests are cancelled on abort and the promise rejects with an
 * AbortError rather than a DataError.
 */
export const loadPokemonDetail = (name: string, signal?: AbortSignal): Promise<PokemonDetail | null> =>
  GRAPHQL_URL ? graphqlDetail(GRAPHQL_URL, name, signal) : restDetail(name, signal);

/**
 * A move, or null when it does not exist. Moves are read over REST in both
 * modes (through the adapter's REST routes when GraphQL is on).
 */
export const loadMove = async (name: string): Promise<IPokemonData | null> => {
  try {
    const response = await PokemonListService.getMove(name);
    return response.data;
  } catch (error) {
    if (httpStatus(error) === 404) return null;
    throw restError(error);
  }
};

/** Names per types request; the API takes up to 50. */
export const CARD_TYPES_BATCH = 48;

const restCardTypes = async (names: string[], signal?: AbortSignal): Promise<Record<string, string[]>> => {
  const settled = await Promise.allSettled(names.map((name) => PokemonListService.get(name, { signal })));
  if (signal?.aborted) throw abortError();
  const types: Record<string, string[]> = {};
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled')
      types[names[i]] = result.value.data.types.map((t: { type: { name: string } }) => t.type.name);
  });
  return types;
};

const graphqlCardTypes = async (
  url: string,
  names: string[],
  signal?: AbortSignal
): Promise<Record<string, string[]>> => {
  const types: Record<string, string[]> = {};
  for (let start = 0; start < names.length; start += CARD_TYPES_BATCH) {
    const { data } = await graphqlRequest(
      url,
      CARD_TYPES,
      { names: names.slice(start, start + CARD_TYPES_BATCH) },
      { signal }
    );
    for (const pokemon of data?.pokemons ?? []) {
      if (pokemon) types[pokemon.name] = pokemon.types;
    }
  }
  if (signal?.aborted) throw abortError();
  return types;
};

/**
 * Types for the given Pokémon, keyed by name, for cards. Names that fail
 * are left out (a card shows without types). Rejects with an AbortError
 * once `signal` is aborted, so a superseded request never delivers data.
 */
export const loadCardTypes = (names: string[], signal?: AbortSignal): Promise<Record<string, string[]>> =>
  GRAPHQL_URL ? graphqlCardTypes(GRAPHQL_URL, names, signal) : restCardTypes(names, signal);
