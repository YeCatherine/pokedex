import React, { useEffect, useState } from 'react';
import { pokemonListService } from '@/services';
import usePokemonCapture from '@/hooks/usePokemonCapture';
import IPokemonData from '@/types/IPokemonData';
import { Spinner } from '@monorepo/components';
import PokemonCard from '../PokemonCard/PokemonCard';

/**
 * Functional component for random notcaptured pokemon.
 * @param props Captured pokemon.
 * @constructor of NotCapturedPokemon.
 */
const RandomPokemon: React.FC = () => {
  const [pokemons, setPokemons] = useState<Array<IPokemonData>>([]);
  const { capturedPokemons } = usePokemonCapture();
  const [randomPokemon, setRandomPokemon] = useState<IPokemonData>();

  /**
   * Gets the all pokemon.
   */
  useEffect(() => {
    pokemonListService
      .getAll()
      .then((response: any) => {
        setPokemons(response.data.results);
      })
      .catch((e: any) => {
        console.log(e);
      });
  }, []);

  /**
   * Gets the random pokemon.
   */
  useEffect(() => {
    const captured = new Set(capturedPokemons.map(({ name }) => name));
    const freePokemons = pokemons.filter(({ name }) => !captured.has(name));
    setRandomPokemon(freePokemons[Math.floor(Math.random() * freePokemons.length)]);
  }, [capturedPokemons, pokemons]);

  if (!randomPokemon) {
    return <Spinner />;
  }

  return (
    <>
      <h4>See also</h4>
      <div className="list-group d-flex flex-wrap flex-row justify-content-center">
        <PokemonCard pokemon={randomPokemon} />
      </div>
    </>
  );
};

export default RandomPokemon;
