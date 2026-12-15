import React, { useEffect, useState } from 'react';
import { getIdFromURL } from '../../Services/Common';
import IPokemonSimpleComponent from '../../Types/IPokemonSimpleComponent';
import ReactImageFallback from 'react-image-fallback';
import { SPRITE_BASE_URL } from '../../config';
import artworkPlaceholder from '../../assets/artwork-placeholder.svg';

/**
 * Gets the image of the pokemon.
 * @param props
 * @constructor The functional component for PokemonImage.
 */
const PokemonImage: React.FC<IPokemonSimpleComponent> = (props) => {
  const { pokemon } = props;
  /**
   * Pokemon Id.
   */
  const [pokemonImageURL, setPokemonImageURL] = useState<string>('');
  const [pokemonFallbackImageURL, setFallbackPokemonImageURL] = useState<string>(
    '');

  useEffect(() => {
    let pokemonId: number | undefined;
    if (typeof pokemon.id !== 'undefined') {
      pokemonId = pokemon.id;
    }
    else {
      pokemonId = getIdFromURL(pokemon.url);
    }

    if (typeof pokemon.sprites?.other?.front_default?.front_default !==
      'undefined') {
      setPokemonImageURL(pokemon.sprites.other.front_default.front_default);
    }
    else {
      setPokemonImageURL(
        `${SPRITE_BASE_URL}/other/official-artwork/${pokemonId}.png`);
    }

    if (typeof pokemon.sprites?.other?.front_default?.front_default !==
      'undefined') {
      setPokemonImageURL(pokemon.sprites.front_default);
    }
    else {
      setFallbackPokemonImageURL(
        `${SPRITE_BASE_URL}/${pokemonId}.png`);
    }
  }, [pokemon]);

  return <ReactImageFallback
    src={pokemonImageURL}
    fallbackImage={pokemonFallbackImageURL}
    initialImage={artworkPlaceholder}
    alt={pokemon.name}
    className="pokemon-main-image"/>;
};

export default PokemonImage;
