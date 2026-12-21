import React from 'react';
import { Link } from 'react-router-dom';
import PokemonImage from './PokemonImage';
import CaptureButton from './CaptureButton';
import TypeChips from './TypeChips';
import { Card } from './kit';
import IPokemonData from '../../Types/IPokemonData';
import type { PokemonSummary } from '../../Types/IPokemonSimpleComponent';
import { getIdFromURL } from '../../Services/Common';
import { useI18n } from '../../i18n';

/** "#007" style number, or empty when the id is unknown. */
export const formatId = (id?: number): string =>
  typeof id === 'number' && !Number.isNaN(id) ? `#${String(id).padStart(3, '0')}` : '';

export const pokemonId = (pokemon: Pick<IPokemonData, 'id' | 'url'>): number | undefined =>
  typeof pokemon.id === 'number' ? pokemon.id : getIdFromURL(pokemon.url);

interface PokemonCardProps {
  pokemon: PokemonSummary;
  /** Types, when known; the card keeps its size without them. */
  types?: string[];
  /** Heading level of the name inside the page outline. */
  headingLevel?: 2 | 3;
}

/**
 * A creature in a grid: number, name, types, artwork and the capture
 * toggle. The name is the link; it stretches over the whole card.
 */
const PokemonCard: React.FC<PokemonCardProps> = ({ pokemon, types, headingLevel = 3 }) => {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const { nameOf } = useI18n();
  const id = pokemonId(pokemon);
  return (
    <Card as="article" interactive className="pokemon-card">
      <div className="pokemon-card__media">
        <PokemonImage pokemon={pokemon} decorative />
      </div>
      <div className="pokemon-card__body">
        <p className="pokemon-id">{formatId(id)}</p>
        <Heading className="pokemon-name">
          <Link className="pokemon-card__link" to={`/pokemon/${pokemon.name}`}>
            {nameOf(pokemon.name, id)}
          </Link>
        </Heading>
        <div className="pokemon-card__types">{types && <TypeChips types={types} />}</div>
      </div>
      <CaptureButton pokemon={pokemon} />
    </Card>
  );
};

export default PokemonCard;
