import React, { useEffect, useState } from 'react';
import usePokemonCapture from '../../Hooks/usePokemonCapture';
import IPokemonData from '../../Types/IPokemonData';
import PokemonImage from './PokemonImage';
import { formatId, pokemonId } from './PokemonCard';
import { ButtonLink, Skeleton } from './kit';
import { ArrowRightIcon } from '../Layout/icons';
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

interface SpotlightProps {
  /** The catalog to pick from; empty while it loads. */
  pokemons: IPokemonData[];
  /** Optional content under the name (the creature's types). */
  renderTypes?: (pokemon: IPokemonData) => React.ReactNode;
}

/**
 * The Explore page's spotlight: a random species not captured yet, shown
 * large with a link to its details. Keeps its size while loading.
 */
const NotCapturedPokemon: React.FC<SpotlightProps> = ({ pokemons, renderTypes }) => {
  const { capturedPokemons } = usePokemonCapture();
  const [randomPokemon, setRandomPokemon] = useState<IPokemonData>();

  useEffect(() => {
    const captured = new Set(capturedPokemons.map((pokemon) => pokemon.name));
    const free = pokemons.filter((pokemon) => !captured.has(pokemon.name));
    setRandomPokemon(pickRandom(free, suggestionRandom()));
  }, [capturedPokemons, pokemons]);

  if (!randomPokemon) {
    return (
      <section className="spotlight spotlight--loading" aria-busy="true" aria-label="Spotlight">
        <div className="spotlight__text">
          <Skeleton width="6rem" height="2rem"/>
          <Skeleton width="70%" height="4rem"/>
          <Skeleton width="10rem" height="3rem" radius="var(--forma-radius-control)"/>
        </div>
      </section>
    );
  }

  const number = formatId(pokemonId(randomPokemon));
  return (
    <section className="spotlight" aria-labelledby="spotlight-name">
      <span className="spotlight__number" aria-hidden="true">{number.slice(1)}</span>
      <div className="spotlight__text">
        <p className="spotlight__eyebrow">Not captured yet</p>
        <p className="pokemon-id spotlight__id">{number}</p>
        <h2 id="spotlight-name" className="spotlight__name pokemon-name">{randomPokemon.name}</h2>
        <div className="spotlight__types">{renderTypes?.(randomPokemon)}</div>
        <ButtonLink to={`/pokemon/${randomPokemon.name}`} size="lg" iconEnd={<ArrowRightIcon/>}>
          View details
        </ButtonLink>
      </div>
      <div className="spotlight__art">
        <PokemonImage pokemon={randomPokemon} eager decorative className="spotlight__image"/>
      </div>
    </section>
  );
};

export default NotCapturedPokemon;
