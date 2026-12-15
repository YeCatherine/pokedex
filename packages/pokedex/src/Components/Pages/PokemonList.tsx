import React, { useMemo, useState } from 'react';
import IPokemonData from '../../Types/IPokemonData';
import PokemonGrid from '../UI/PokemonGrid';
import NotCapturedPokemon from '../UI/NotCapturedPokemon';
import LoadError from '../UI/LoadError';
import { Button, EmptyState, VisuallyHidden } from '../UI/kit';
import useCatalog from '../../Hooks/useCatalog';

export enum SortDirection {
  SortIDAsc = 'SortIDAsc',
  SortIDDesc = 'SortIDDesc',
  SortNameAZ = 'SortNameAZ',
  SortNameZA = 'SortNameZA',
}

export const SORT_LABELS: Record<SortDirection, string> = {
  [SortDirection.SortIDAsc]: 'Number, low to high',
  [SortDirection.SortIDDesc]: 'Number, high to low',
  [SortDirection.SortNameAZ]: 'Name, A to Z',
  [SortDirection.SortNameZA]: 'Name, Z to A'
};

const compare = (sort: SortDirection) => (a: IPokemonData, b: IPokemonData): number => {
  switch (sort) {
    case SortDirection.SortIDDesc:
      return b.id - a.id;
    case SortDirection.SortNameAZ:
      return a.name.localeCompare(b.name);
    case SortDirection.SortNameZA:
      return b.name.localeCompare(a.name);
    default:
      return a.id - b.id;
  }
};

/** Name contains the query, or the number matches ("7", "#007"). */
export const matchesQuery = (pokemon: IPokemonData, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const number = q.replace(/^#/, '');
  if (/^\d+$/.test(number)) return pokemon.id === Number(number);
  return pokemon.name.toLowerCase().includes(q);
};

/** Explore: the spotlight, then every species with search and sort. */
const PokemonList: React.FC = () => {
  const { pokemons, error, loading, retry } = useCatalog();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortDirection>(SortDirection.SortIDAsc);

  const results = useMemo(
    () => pokemons.filter((pokemon) => matchesQuery(pokemon, query)).sort(compare(sort)),
    [pokemons, query, sort]
  );

  if (error) {
    return <LoadError title="Couldn't load the Pokédex" error={error} onRetry={retry}/>;
  }

  return (
    <div className="page explore-page">
      <h1 className="visually-hidden">Explore species</h1>
      <NotCapturedPokemon pokemons={pokemons}/>
      <section className="results" aria-labelledby="results-title">
        <div className="toolbar">
          <h2 id="results-title" className="toolbar__title">
            All species <span className="toolbar__count">{loading ? '' : results.length}</span>
          </h2>
          <label className="search-field">
            <VisuallyHidden>Search species</VisuallyHidden>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7"/>
              <path d="M20 20l-3.5-3.5"/>
            </svg>
            <input type="search" placeholder="Search species…" value={query} onChange={(e) => setQuery(e.target.value)}/>
          </label>
          <label className="select-field">
            <span className="select-field__label">Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortDirection)}>
              {Object.values(SortDirection).map((value) => (
                <option key={value} value={value}>{SORT_LABELS[value]}</option>
              ))}
            </select>
          </label>
        </div>
        {loading ? (
          <PokemonGrid pokemons={[]} loading/>
        ) : results.length ? (
          <PokemonGrid pokemons={results}/>
        ) : (
          <EmptyState
            title={`No species match "${query.trim()}"`}
            description="Check the spelling, or search by number."
            action={<Button variant="secondary" onPress={() => setQuery('')}>Clear search</Button>}
          />
        )}
      </section>
    </div>
  );
};

export default PokemonList;
