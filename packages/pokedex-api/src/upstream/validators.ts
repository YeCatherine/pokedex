/**
 * Structural checks for the upstream fields the Pokédex app relies on.
 * Anything that fails is treated as a malformed upstream response.
 */
export type Resource = 'pokemon-species-list' | 'pokemon-species' | 'pokemon' | 'move' | 'evolution-chain' | 'language-list';

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNamed = (v: unknown): boolean => isObject(v) && typeof v.name === 'string';
const isNamedResource = (v: unknown): boolean => isNamed(v) && typeof (v as Json).url === 'string';
const arrayOf = (v: unknown, item: (x: unknown) => boolean): boolean => Array.isArray(v) && v.every(item);
const listOf = (v: unknown): boolean => isObject(v) && arrayOf(v.results, isNamedResource);

const nested = (key: string) => (v: unknown) => isObject(v) && isNamed(v[key]);

const isChainLink = (v: unknown): boolean =>
  isObject(v) && isNamedResource(v.species) && arrayOf(v.evolves_to, isChainLink);

const VALIDATORS: Record<Resource, (body: unknown) => boolean> = {
  'pokemon-species-list': listOf,
  'language-list': (v) => isObject(v) && arrayOf(v.results, isNamed),
  'pokemon-species': (v) =>
    isObject(v) &&
    typeof v.id === 'number' &&
    typeof v.name === 'string' &&
    arrayOf(v.names, (n) => isNamed(n) && nested('language')(n)) &&
    (v.evolution_chain === null || (isObject(v.evolution_chain) && typeof v.evolution_chain.url === 'string')),
  pokemon: (v) =>
    isObject(v) &&
    typeof v.id === 'number' &&
    typeof v.name === 'string' &&
    typeof v.height === 'number' &&
    typeof v.weight === 'number' &&
    arrayOf(v.stats, (s) => isObject(s) && typeof s.base_stat === 'number' && isNamed(s.stat)) &&
    arrayOf(v.abilities, nested('ability')) &&
    arrayOf(v.types, nested('type')) &&
    arrayOf(v.moves, nested('move')),
  move: (v) =>
    isObject(v) &&
    typeof v.name === 'string' &&
    (v.power === null || typeof v.power === 'number') &&
    Array.isArray(v.effect_entries) &&
    arrayOf(v.learned_by_pokemon, isNamedResource),
  'evolution-chain': (v) => isObject(v) && typeof v.id === 'number' && isChainLink(v.chain)
};

export const isValidResource = (resource: Resource, body: unknown): boolean => VALIDATORS[resource](body);
