import React, { useEffect, useMemo, useState } from 'react';
import IPokemonData from '../../Types/IPokemonData';
import PokemonGrid from '../UI/PokemonGrid';
import NotCapturedPokemon from '../UI/NotCapturedPokemon';
import LoadError from '../UI/LoadError';
import { Button, EmptyState, VisuallyHidden } from '../UI/kit';
import useCatalog from '../../Hooks/useCatalog';
import useCardTypes from '../../Hooks/useCardTypes';
import TypeChips from '../UI/TypeChips';
import useDiscoveryFilters, { SortId, SORTS } from '../../Hooks/useDiscoveryFilters';

/** Cards shown per page; one types request covers a page. */
export const PAGE_SIZE = 48;

/** Name contains the query, or the number matches ("7", "#007"). */
export const matchesQuery = (pokemon: IPokemonData, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const number = q.replace(/^#/, '');
  if (/^\d+$/.test(number)) return pokemon.id === Number(number);
  return pokemon.name.toLowerCase().includes(q);
};

/** Types under the spotlight's name. */
const SpotlightTypes: React.FC<{ name: string }> = ({ name }) => {
  const types = useCardTypes(useMemo(() => [name], [name]))[name];
  return types ? <TypeChips types={types} /> : null;
};

/** Explore: the spotlight, then every species with search and sort (both in the URL). */
const PokemonList: React.FC = () => {
  const { pokemons, error, loading, retry } = useCatalog();
  const { query, sort, setQuery, setSort } = useDiscoveryFilters();

  const results = useMemo(
    () => pokemons.filter((pokemon) => matchesQuery(pokemon, query)).sort(SORTS[sort].compare),
    [pokemons, query, sort]
  );
  const [pages, setPages] = useState(1);
  useEffect(() => setPages(1), [query, sort]);
  const visible = useMemo(() => results.slice(0, pages * PAGE_SIZE), [results, pages]);
  const types = useCardTypes(useMemo(() => visible.map((pokemon) => pokemon.name), [visible]));
  const remaining = results.length - visible.length;

  if (error) {
    return <LoadError title="Couldn't load the Pokédex" error={error} onRetry={retry} />;
  }

  return (
    <div className="page explore-page">
      <h1 className="visually-hidden">Explore species</h1>
      {/* While searching, results come first (on a phone the hero would fill the screen). */}
      {!query.trim() && (
        <NotCapturedPokemon pokemons={pokemons} renderTypes={(pokemon) => <SpotlightTypes name={pokemon.name} />} />
      )}
      <section className="results" aria-labelledby="results-title">
        <div className="toolbar">
          <h2 id="results-title" className="toolbar__title">
            All species <span className="toolbar__count">{loading ? '' : results.length}</span>
          </h2>
          <label className="search-field">
            <VisuallyHidden>Search species</VisuallyHidden>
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
            <input
              type="search"
              placeholder="Search species…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="select-field">
            <span className="select-field__label">Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortId)}>
              {(Object.keys(SORTS) as SortId[]).map((value) => (
                <option key={value} value={value}>
                  {SORTS[value].label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {loading ? (
          <PokemonGrid pokemons={[]} loading />
        ) : results.length ? (
          <>
            <PokemonGrid pokemons={visible} types={types} />
            {remaining > 0 && (
              <div className="results__more">
                <Button
                  variant="secondary"
                  onPress={() => setPages(pages + 1)}
                >{`Show more (${remaining} left)`}</Button>
              </div>
            )}
          </>
        ) : (
          <EmptyState
            title={`No species match "${query.trim()}"`}
            description="Check the spelling, or search by number."
            action={
              <Button variant="secondary" onPress={() => setQuery('')}>
                Clear search
              </Button>
            }
          />
        )}
      </section>
    </div>
  );
};

export default PokemonList;
