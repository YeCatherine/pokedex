import React, { useEffect, useState } from 'react';
import { getIdFromURL } from '../../Services/Common';
import IPokemonSimpleComponent from '../../Types/IPokemonSimpleComponent';
import { artworkSources as sourcesFor } from '@pokedex/core';
import { SPRITE_BASE_URL } from '../../config';
import artworkPlaceholder from '../../assets/artwork-placeholder.svg';

/** Intrinsic size of the artwork slot; CSS scales it, the ratio stays 1:1. */
export const ARTWORK_SIZE = 240;

/** Artwork first, then the small sprite, then the bundled placeholder. */
export const artworkSources = (pokemon: IPokemonSimpleComponent['pokemon']): string[] => {
  const id = typeof pokemon.id !== 'undefined' ? pokemon.id : getIdFromURL(pokemon.url);
  if (typeof id === 'undefined') return [artworkPlaceholder];
  return [...sourcesFor(Number(id), SPRITE_BASE_URL), artworkPlaceholder];
};

/**
 * Pokémon artwork. Width and height are set up front so the card keeps its
 * size while the image loads, and each failed source falls back to the next.
 * `decorative` gives it an empty alt where the name is already next to it.
 */
const PokemonImage: React.FC<
  IPokemonSimpleComponent & { className?: string; eager?: boolean; decorative?: boolean }
> = ({ pokemon, className = 'pokemon-main-image', eager = false, decorative = false }) => {
  const sources = artworkSources(pokemon);
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [pokemon.id, pokemon.url]);

  return (
    <img
      src={sources[Math.min(index, sources.length - 1)]}
      onError={() => setIndex((i) => Math.min(i + 1, sources.length - 1))}
      alt={decorative ? '' : pokemon.name}
      width={ARTWORK_SIZE}
      height={ARTWORK_SIZE}
      loading={eager ? 'eager' : 'lazy'}
      {...(eager ? { fetchpriority: 'high' } : {})}
      decoding="async"
      className={className}
    />
  );
};

export default PokemonImage;
