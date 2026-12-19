import type { SearchFilterInput } from '@pokedex/core';

/**
 * The person's edits to the understood filter, kept in the URL so a refined
 * search can be shared and survives reload. A parameter that is present
 * replaces what the question said (empty clears it); an absent one keeps it.
 *
 *   ?q=fast+water+creatures&types=ember&min=&sort=attack&item=1
 */
export interface Refine {
  types?: string[];
  minStats?: Array<{ name: string; value: number }>;
  sortBy?: string | null;
  evolvesWithItem?: boolean;
}

export const STATS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'] as const;
const KEYS = ['types', 'min', 'sort', 'item'] as const;

const list = (value: string) =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function readRefine(params: URLSearchParams): Refine {
  const out: Refine = {};
  const types = params.get('types');
  if (types !== null) out.types = list(types).slice(0, 2);
  const min = params.get('min');
  if (min !== null) {
    out.minStats = list(min)
      .map((pair) => pair.split(':'))
      .filter(
        ([name, value]) =>
          (STATS as readonly string[]).includes(name) && /^\d{1,3}$/.test(value ?? '') && Number(value) > 0
      )
      .map(([name, value]) => ({ name, value: Number(value) }));
  }
  const sort = params.get('sort');
  if (sort !== null) out.sortBy = (STATS as readonly string[]).includes(sort) ? sort : null;
  const item = params.get('item');
  if (item !== null) out.evolvesWithItem = item === '1';
  return out;
}

/** Same URL with `refine` applied on top of what is already refined; `q` and the rest stay. */
export function writeRefine(params: URLSearchParams, refine: Refine): URLSearchParams {
  const next = new URLSearchParams(params);
  if (refine.types !== undefined) next.set('types', refine.types.join(','));
  if (refine.minStats !== undefined) next.set('min', refine.minStats.map((s) => `${s.name}:${s.value}`).join(','));
  if (refine.sortBy !== undefined) next.set('sort', refine.sortBy ?? '');
  if (refine.evolvesWithItem !== undefined) next.set('item', refine.evolvesWithItem ? '1' : '0');
  return next;
}

/** A new question starts from what it says, not from the last question's edits. */
export function clearRefine(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of KEYS) next.delete(key);
  return next;
}

export const isRefined = (refine: Refine): boolean => Object.keys(refine).length > 0;

/** The GraphQL `filter` argument: only the edited fields; the rest left to the question. */
export function toFilterInput(refine: Refine): SearchFilterInput | null {
  if (!isRefined(refine)) return null;
  return {
    names: undefined,
    move: undefined,
    ability: undefined,
    evolvesFrom: undefined,
    evolvesInto: undefined,
    types: refine.types,
    minStats: refine.minStats,
    sortBy: refine.sortBy,
    evolvesWithItem: refine.evolvesWithItem
  };
}
