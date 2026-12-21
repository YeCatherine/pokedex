import React from 'react';
import PokemonCard from './PokemonCard';
import { Skeleton } from './kit';
import type { PokemonSummary } from '../../Types/IPokemonSimpleComponent';
import { useT } from '../../i18n';

interface PokemonGridProps {
  pokemons: PokemonSummary[];
  /** Types per name, for the cards that have them. */
  types?: Record<string, string[]>;
  /** Shows placeholder cards of the same size while loading. */
  loading?: boolean;
  placeholders?: number;
}

/** Responsive grid of creature cards. */
const PokemonGrid: React.FC<PokemonGridProps> = ({ pokemons, types, loading = false, placeholders = 8 }) => {
  const t = useT();
  if (loading) {
    return (
      <ul className="pokemon-grid" aria-busy="true" aria-label={t('common.loadingSpecies')}>
        {Array.from({ length: placeholders }, (_, i) => (
          <li key={i} className="pokemon-card pokemon-card--placeholder forma-card">
            <div className="pokemon-card__media">
              <Skeleton height="100%" />
            </div>
            <div className="pokemon-card__body">
              <Skeleton width="3rem" height="1em" />
              <Skeleton width="70%" height="1.5rem" />
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="pokemon-grid">
      {pokemons.map((pokemon) => (
        <li key={pokemon.name}>
          <PokemonCard pokemon={pokemon} types={types?.[pokemon.name]} />
        </li>
      ))}
    </ul>
  );
};

export default PokemonGrid;
