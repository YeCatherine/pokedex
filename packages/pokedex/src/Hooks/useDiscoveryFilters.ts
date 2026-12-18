import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import IPokemonData from '../Types/IPokemonData';

/**
 * Explore's search and sort, kept in the URL (?q=…&sort=…) so a link,
 * a reload and the back button all restore the same results. Defaults are
 * left out of the URL; an unknown sort falls back to the default.
 */
export const SORTS = {
  number: { label: 'Number, low to high', compare: (a: IPokemonData, b: IPokemonData) => a.id - b.id },
  'number-desc': { label: 'Number, high to low', compare: (a: IPokemonData, b: IPokemonData) => b.id - a.id },
  name: { label: 'Name, A to Z', compare: (a: IPokemonData, b: IPokemonData) => a.name.localeCompare(b.name) },
  'name-desc': { label: 'Name, Z to A', compare: (a: IPokemonData, b: IPokemonData) => b.name.localeCompare(a.name) }
} as const;

export type SortId = keyof typeof SORTS;
export const DEFAULT_SORT: SortId = 'number';

const isSort = (value: string | null): value is SortId =>
  value !== null && Object.prototype.hasOwnProperty.call(SORTS, value);

export interface DiscoveryFilters {
  query: string;
  sort: SortId;
  setQuery: (query: string) => void;
  setSort: (sort: SortId) => void;
}

export default function useDiscoveryFilters(): DiscoveryFilters {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const sortParam = params.get('sort');
  const sort = isSort(sortParam) ? sortParam : DEFAULT_SORT;

  const update = useCallback(
    (key: 'q' | 'sort', value: string, fallback: string) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value && value !== fallback) next.set(key, value);
          else next.delete(key);
          return next;
        },
        // Editing filters replaces the entry: Back leaves Explore, not one keystroke.
        { replace: true }
      ),
    [setParams]
  );

  return {
    query,
    sort,
    setQuery: useCallback((value: string) => update('q', value, ''), [update]),
    setSort: useCallback((value: SortId) => update('sort', value, DEFAULT_SORT), [update])
  };
}
