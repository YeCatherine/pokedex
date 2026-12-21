import { useCallback, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { FACET_IDS, type FacetId, type FacetSelection } from '@pokedex/core';
import IPokemonData from '../../Types/IPokemonData';

/**
 * Explore's search, sort and facets, kept in the URL
 * (?q=…&sort=…&type=electric,fire&color=yellow&gen=1…) so a link, a reload
 * and the back button all restore the same results. Defaults are left out
 * of the URL; an unknown sort falls back to the default.
 *
 * "relevance" orders by how well the words match; it is the default while
 * the query has words to rank (the page passes that default to setSort).
 * `label` is English; the page shows t(`sort.${id}`) (src/i18n).
 */
export const SORTS = {
  relevance: { label: 'Best match', compare: (a: IPokemonData, b: IPokemonData) => (a.id ?? 0) - (b.id ?? 0) },
  number: { label: 'Number, low to high', compare: (a: IPokemonData, b: IPokemonData) => (a.id ?? 0) - (b.id ?? 0) },
  'number-desc': {
    label: 'Number, high to low',
    compare: (a: IPokemonData, b: IPokemonData) => (b.id ?? 0) - (a.id ?? 0)
  },
  name: { label: 'Name, A to Z', compare: (a: IPokemonData, b: IPokemonData) => a.name.localeCompare(b.name) },
  'name-desc': { label: 'Name, Z to A', compare: (a: IPokemonData, b: IPokemonData) => b.name.localeCompare(a.name) }
} as const;

export type SortId = keyof typeof SORTS;
export const DEFAULT_SORT: SortId = 'number';

const isSort = (value: string | null): value is SortId =>
  value !== null && Object.prototype.hasOwnProperty.call(SORTS, value);

/** "electric,fire" -> ['electric', 'fire']; empty parts dropped, duplicates removed. */
const listOf = (value: string | null): string[] =>
  value
    ? Array.from(
        new Set(
          value
            .split(',')
            .map((v) => v.trim().toLowerCase())
            .filter(Boolean)
        )
      )
    : [];

export interface DiscoveryFilters {
  query: string;
  /** The sort in the URL, or the default. */
  sort: SortId;
  /** True when the URL names a sort (the person picked one). */
  sortChosen: boolean;
  facets: FacetSelection;
  setQuery: (query: string) => void;
  /** Sets the sort; the page's current default is left out of the URL. */
  setSort: (sort: SortId, fallback?: SortId) => void;
  toggleFacet: (facet: FacetId, value: string) => void;
  /** Several changes in one history entry: new query and facets (undefined keeps the current). */
  update: (next: { query?: string; facets?: FacetSelection }) => void;
}

export default function useDiscoveryFilters(): DiscoveryFilters {
  const [params, setParams] = useSearchParams();
  const { pathname: route } = useLocation();
  const query = params.get('q') ?? '';
  const sortParam = params.get('sort');
  const sort = isSort(sortParam) ? sortParam : DEFAULT_SORT;
  const facetKey = FACET_IDS.map((id) => params.get(id) ?? '').join('|');
  const facets = useMemo(() => {
    const out: FacetSelection = {};
    for (const id of FACET_IDS) {
      const values = listOf(params.get(id));
      if (values.length) out[id] = values;
    }
    return out;
    // facetKey is the facet part of the URL; other params do not change facets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facetKey]);

  // Editing filters replaces the entry: Back leaves Explore, not one keystroke.
  const write = useCallback(
    (change: (next: URLSearchParams) => void) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          change(next);
          return next;
        },
        { replace: true }
      );
      // Under a basename the router writes the root as "/pokedex?…", and hosts
      // redirect "/pokedex" to "/pokedex/" without the query: a reload lost
      // every filter. BrowserRouter has already written the URL; keep the slash.
      const here = window.location;
      if (route === '/' && !here.pathname.endsWith('/'))
        window.history.replaceState(window.history.state, '', `${here.pathname}/${here.search}${here.hash}`);
    },
    [setParams, route]
  );

  const setValue = (next: URLSearchParams, key: string, value: string, fallback = '') => {
    if (value && value !== fallback) next.set(key, value);
    else next.delete(key);
  };

  return {
    query,
    sort,
    sortChosen: isSort(sortParam),
    facets,
    setQuery: useCallback((value: string) => write((next) => setValue(next, 'q', value)), [write]),
    setSort: useCallback(
      (value: SortId, fallback: SortId = DEFAULT_SORT) => write((next) => setValue(next, 'sort', value, fallback)),
      [write]
    ),
    toggleFacet: useCallback(
      (facet: FacetId, value: string) =>
        write((next) => {
          const values = listOf(next.get(facet));
          const toggled = values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
          setValue(next, facet, toggled.join(','));
        }),
      [write]
    ),
    update: useCallback(
      ({ query: nextQuery, facets: nextFacets }: { query?: string; facets?: FacetSelection }) =>
        write((next) => {
          if (nextQuery !== undefined) setValue(next, 'q', nextQuery);
          if (nextFacets) for (const id of FACET_IDS) setValue(next, id, (nextFacets[id] ?? []).join(','));
        }),
      [write]
    )
  };
}
