import React from 'react';

import { getIdFromURL } from '@/services/Common';
import IPokemonSimpleComponent from '@/types/IPokemonSimpleComponent';
import CardMedia from '@mui/material/CardMedia';

/**
 * Gets the image of the pokemon from services.
 * @param props
 * @constructor The functional component for PokemonImage.
 */
const PokemonImage: React.FC<IPokemonSimpleComponent> = ({ pokemon }) => {
  const id = pokemon.id ?? getIdFromURL(pokemon.url);
  const pokemonImageURL =
    pokemon.sprites?.other?.front_default?.front_default ??
    `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;
  return (
    <CardMedia
      component="img"
      height="200"
      image={pokemonImageURL}
      alt={pokemon.name}
      onError={(event) => {
        const image = event.currentTarget;
        const fallback =
          pokemon.sprites?.front_default ??
          `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`;
        if (image.getAttribute('src') !== fallback) image.setAttribute('src', fallback);
      }}
    />
  );
};

export default PokemonImage;
