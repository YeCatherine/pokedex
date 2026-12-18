import { useEffect, useState } from 'react';
import useLocalStorage from './useLocalStorage';
import IPokemonData from '../Types/IPokemonData';
import { loadCatalog } from '../Services/pokedexData';
import { DataError, toDataError } from '../Services/DataError';

export interface Catalog {
  pokemons: IPokemonData[];
  /** Set when the catalog could not be loaded and nothing is cached. */
  error?: DataError;
  loading: boolean;
  retry: () => void;
}

/**
 * Every species (id and name), loaded once and kept in localStorage so the
 * list works offline and later visits start instantly.
 */
export default function useCatalog(): Catalog {
  const [pokemons, setPokemons] = useLocalStorage<IPokemonData[]>('pokemonsList', []);
  const [error, setError] = useState<DataError>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (pokemons.length) {
      return undefined;
    }
    let current = true;
    setError(undefined);
    loadCatalog()
      .then((entries) => current && setPokemons(entries as IPokemonData[]))
      .catch((e: unknown) => current && setError(toDataError(e)));
    return () => {
      current = false;
    };
    // Runs once per attempt: a stored list is checked when it runs, and
    // re-running when that list changes would refetch what was just saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  return {
    pokemons,
    error: pokemons.length ? undefined : error,
    loading: !pokemons.length && !error,
    retry: () => setAttempt((n) => n + 1)
  };
}
