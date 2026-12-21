import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Dialog } from '@forma/ui';
import { FACET_IDS, type FacetId, type FacetSelection, type Interpretation } from '@pokedex/core';
import IPokemonData from '../../Types/IPokemonData';
import PokemonGrid from '../UI/PokemonGrid';
import NotCapturedPokemon from '../UI/NotCapturedPokemon';
import LoadError from '../UI/LoadError';
import { Button, EmptyState } from '../UI/kit';
import useCatalog from '../../Hooks/useCatalog';
import useCardTypes from '../../Hooks/useCardTypes';
import useCollection from '../../Hooks/useCollection';
import TypeChips from '../UI/TypeChips';
import useDiscoveryFilters, { SortId, SORTS } from '../../Hooks/useDiscoveryFilters';
import useExploreSearch, { useSettled } from '../../features/explore/useExploreSearch';
import FacetPanel from '../../features/explore/FacetPanel';
import ActiveFilters from '../../features/explore/ActiveFilters';
import { SEARCH_EXAMPLES, useExploreStrings } from '../../features/explore/strings';
import { rich, useT } from '../../i18n';
import '../../features/explore/explore.css';

/** Cards shown per page; one types request covers a page. */
export const PAGE_SIZE = 48;

/** The query without the given interpretations' words (all cut at once, so positions stay valid). */
const withoutSpans = (query: string, spans: Interpretation[]) =>
  spans
    .slice()
    .sort((a, b) => b.start - a.start)
    .reduce((q, span) => `${q.slice(0, span.start)} ${q.slice(span.end)}`, query)
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;])/g, '$1')
    .trim();

const countActive = (facets: FacetSelection) => FACET_IDS.reduce((n, id) => n + (facets[id]?.length ?? 0), 0);

/** Types under the spotlight's name. */
const SpotlightTypes: React.FC<{ name: string }> = ({ name }) => {
  const types = useCardTypes(useMemo(() => [name], [name]))[name];
  return types ? <TypeChips types={types} /> : null;
};

const SearchIcon = () => (
  <svg
    aria-hidden="true"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </svg>
);

const SparkleIcon = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9z" />
    <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" />
  </svg>
);

const FiltersIcon = () => (
  <svg
    aria-hidden="true"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <path d="M4 6h16M7 12h10M10 18h4" />
  </svg>
);

/**
 * Explore: the spotlight, then every species with smart search, facets and
 * sort (all in the URL). The query is read into facets ("lightning" -> type
 * Electric) shown as removable chips; the remaining words rank results.
 * Facets sit beside the results on wide screens and in a sheet on phones.
 * "Ask AI" hands the query to the Smart search popup (?smart=…), which owns
 * written answers.
 */
const PokemonList: React.FC = () => {
  const STRINGS = useExploreStrings();
  const t = useT();
  const { pokemons, error, loading, retry } = useCatalog();
  const { query, sort, sortChosen, facets, setQuery, setSort, toggleFacet, update } = useDiscoveryFilters();
  const collection = useCollection();
  const captured = useMemo(() => new Set(collection.entries.map((entry) => entry.name)), [collection.entries]);
  const search = useExploreSearch(pokemons, query, facets, captured);
  const { out } = search;
  const parsed = out.interpretation;
  const location = useLocation();

  const defaultSort: SortId = out.ranked ? 'relevance' : 'number';
  const sortValue: SortId = sortChosen ? sort : defaultSort;
  const byName = useMemo(() => new Map(pokemons.map((pokemon) => [pokemon.name, pokemon])), [pokemons]);
  const results = useMemo(() => {
    const list = search.entries.map((entry) => byName.get(entry.name)).filter((p): p is IPokemonData => Boolean(p));
    return sortValue === 'relevance' && out.ranked ? list : list.sort(SORTS[sortValue].compare);
  }, [search.entries, byName, sortValue, out.ranked]);

  const active = out.active;
  const filtering = Boolean(query.trim()) || countActive(active) > 0;
  const facetKey = FACET_IDS.map((id) => (facets[id] ?? []).join(',')).join('|');

  const [pages, setPages] = useState(1);
  useEffect(() => setPages(1), [query, sortValue, facetKey]);
  const visible = useMemo(() => results.slice(0, pages * PAGE_SIZE), [results, pages]);
  const types = useCardTypes(useMemo(() => visible.map((pokemon) => pokemon.name), [visible]));
  const remaining = results.length - visible.length;

  // The count is announced once the results settle, not on every keystroke.
  const announced = useSettled(loading ? '' : STRINGS.speciesCount(results.length), 600);

  const [sheetOpen, setSheetOpen] = useState(false);

  const onToggle = useCallback(
    (facet: FacetId, value: string) => {
      const read = parsed.interpreted.filter((i) => i.kind === facet && i.value === value);
      if (!read.length) {
        toggleFacet(facet, value);
        return;
      }
      // Unticking a value read from the query removes its words from the query.
      update({
        query: withoutSpans(query, read),
        facets: { ...facets, [facet]: (facets[facet] ?? []).filter((v) => v !== value) }
      });
    },
    [parsed, query, facets, toggleFacet, update]
  );
  const removeFacet = useCallback(
    (facet: FacetId, value: string) =>
      update({ facets: { ...facets, [facet]: (facets[facet] ?? []).filter((v) => v !== value) } }),
    [facets, update]
  );
  const removeInterpretation = useCallback(
    (interpretation: Interpretation) => setQuery(withoutSpans(query, [interpretation])),
    [query, setQuery]
  );
  const clearAll = useCallback(
    () => update({ query: withoutSpans(query, parsed.interpreted), facets: {} }),
    [query, parsed, update]
  );

  if (error) {
    return <LoadError title={t('explore.loadFailed')} error={error} onRetry={retry} />;
  }

  const panel = (
    <FacetPanel
      values={out.values}
      counts={out.counts}
      active={active}
      onToggle={onToggle}
      loading={search.indexStatus === 'loading'}
      unavailable={search.indexStatus === 'error'}
    />
  );
  const activeCount = countActive(active);
  // The Smart search popup opens itself from ?smart= on any page.
  const asked = query.trim();
  const askHref =
    asked && parsed.number === undefined
      ? (() => {
          const next = new URLSearchParams(location.search);
          next.set('smart', asked);
          return `?${next.toString()}`;
        })()
      : undefined;

  return (
    <div className="page explore-page">
      <h1 className="visually-hidden">{STRINGS.pageTitle}</h1>
      {/* While searching, results come first (on a phone the hero would fill the screen). */}
      {!filtering && (
        <NotCapturedPokemon pokemons={pokemons} renderTypes={(pokemon) => <SpotlightTypes name={pokemon.name} />} />
      )}
      <section className="results" aria-labelledby="results-title">
        <div className="explore-toolbar">
          <div className="explore-toolbar__head">
            <h2 id="results-title" className="explore-toolbar__title">
              {STRINGS.resultsTitle} <span className="explore-toolbar__count">{loading ? '' : results.length}</span>
            </h2>
            {askHref && (
              <Link className="explore-ask" to={askHref} title={STRINGS.askAi(asked)}>
                <SparkleIcon />
                <span className="explore-ask__text">{STRINGS.askAi(asked)}</span>
              </Link>
            )}
          </div>
          <div className="explore-bar">
            <label className="explore-bar__search">
              <span className="visually-hidden">{STRINGS.searchLabel}</span>
              <SearchIcon />
              <input
                type="search"
                placeholder={STRINGS.searchPlaceholder}
                aria-describedby="explore-search-hint"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="explore-bar__controls">
              <label className="explore-bar__sort">
                <span className="explore-bar__label">{STRINGS.sortLabel}</span>
                <select value={sortValue} onChange={(e) => setSort(e.target.value as SortId, defaultSort)}>
                  {(Object.keys(SORTS) as SortId[]).map((value) => (
                    <option key={value} value={value}>
                      {t(`sort.${value}`)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="explore-bar__filters" onClick={() => setSheetOpen(true)}>
                <FiltersIcon />
                {STRINGS.filtersTitle}
                {activeCount > 0 && (
                  <>
                    {' '}
                    {/* Read as "Filters (2)"; the badge shows just the number. */}
                    <span className="visually-hidden">({activeCount})</span>
                    <span className="explore-bar__badge" aria-hidden="true">
                      {activeCount}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
        <p id="explore-search-hint" className={filtering ? 'visually-hidden' : 'explore-hint'}>
          {/* The example queries stay English (the parser reads English), marked so. */}
          {rich(STRINGS.searchHintTemplate, {
            a: <span lang="en">{SEARCH_EXAMPLES[0]}</span>,
            b: <span lang="en">{SEARCH_EXAMPLES[1]}</span>,
            c: <span lang="en">{SEARCH_EXAMPLES[2]}</span>
          })}
        </p>
        <ActiveFilters
          interpreted={parsed.interpreted}
          selected={facets}
          onRemoveInterpretation={removeInterpretation}
          onRemoveFacet={removeFacet}
          onClearAll={clearAll}
        />
        {search.withMeaning && <p className="explore-meaning">{STRINGS.meaningBadge}</p>}
        <div className="explore-layout">
          <aside className="explore-facets" aria-labelledby="explore-facets-title">
            <h2 id="explore-facets-title" className="explore-facets__title">
              {STRINGS.filtersTitle}
            </h2>
            {panel}
          </aside>
          <div className="explore-results">
            {loading ? (
              <PokemonGrid pokemons={[]} loading />
            ) : results.length ? (
              <>
                <PokemonGrid pokemons={visible} types={types} />
                {remaining > 0 && (
                  <div className="results__more">
                    <Button variant="secondary" onPress={() => setPages(pages + 1)}>
                      {STRINGS.showMore(remaining)}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <EmptyState
                title={query.trim() ? STRINGS.noMatchQuery(query.trim()) : STRINGS.noMatchFilters}
                description={STRINGS.noMatchHint}
                action={
                  query.trim() ? (
                    <Button variant="secondary" onPress={() => setQuery('')}>
                      {STRINGS.clearSearch}
                    </Button>
                  ) : (
                    <Button variant="secondary" onPress={clearAll}>
                      {STRINGS.clearAll}
                    </Button>
                  )
                }
              />
            )}
          </div>
        </div>
        <p className="visually-hidden" role="status" aria-live="polite">
          {announced}
        </p>
      </section>
      <Dialog open={sheetOpen} onOpenChange={setSheetOpen} title={STRINGS.filtersTitle} variant="sheet">
        <div className="explore-sheet">
          {panel}
          <div className="explore-sheet__actions">
            {activeCount > 0 && (
              <Button variant="ghost" onPress={clearAll}>
                {STRINGS.clearAll}
              </Button>
            )}
            <Button onPress={() => setSheetOpen(false)}>{STRINGS.showResults(results.length)}</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};

export default PokemonList;
