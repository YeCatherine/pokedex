import React, { useEffect, useState } from 'react';
import PokemonListService from '../../Services/PokemonListService';
import usePokemonCapture from '../../Hooks/usePokemonCapture';
import IPokemonData from '../../Types/IPokemonData';
import PokemonCard from './PokemonCard';
import Spinner from './Spinner';
import { RANDOM_SEED } from '../../config';
import { createSeededRandom, pickRandom } from '../../Services/Random';

/**
 * Generator for one suggestion. With REACT_APP_RANDOM_SEED set, a fresh seeded
 * generator is created per pick, so the same seed and list always give the
 * same creature (dev StrictMode, production build, remounts); otherwise
 * Math.random.
 */
const suggestionRandom = (): (() => number) =>
  typeof RANDOM_SEED === 'number' ? createSeededRandom(RANDOM_SEED) : Math.random;

/**
 * Functional component for random notcaptured pokemon.
 * @param props Captured pokemon.
 * @constructor of NotCapturedPokemon.
 */
const NotCapturedPokemon: React.FC = (props) => {
  const [pokemons, setPokemons] = useState<Array<IPokemonData>>([]);
  const { capturedPokemons } = usePokemonCapture();
  const [randomPokemon, setRandomPokemon] = useState<IPokemonData>();

  /**
   * Gets the all pokemon.
   */
  useEffect(() => {
    PokemonListService.getAll()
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
    let captured: Array<IPokemonData> = Array.from(capturedPokemons);

    const freePokemons = pokemons.filter(x => {
      for (let capturedIndex in captured) {
        if (captured[capturedIndex].name === x.name) {
          // Remove captured from the list of comparison to reduce task
          // complexity.
          captured = captured.splice(0, 1);
          return false;
        }
      }
      return x;
    });
    setRandomPokemon(pickRandom(freePokemons, suggestionRandom()));
  }, [capturedPokemons, pokemons]);

  if (!randomPokemon) {
    return (<Spinner/>);
  }

  return (
    <>
      <h4>See also</h4>
      <div
        className="list-group d-flex flex-wrap flex-row justify-content-center">
        <PokemonCard pokemon={randomPokemon}/>
      </div>
    </>
  );
};
export default NotCapturedPokemon;
