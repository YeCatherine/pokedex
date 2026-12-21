import React, { useEffect, useMemo, useRef, useState } from 'react';
import useCollection from '../../shared/hooks/useCollection';
import IPokemonData from '../../Types/IPokemonData';
import PokemonImage from '../../shared/ui/PokemonImage';
import { formatId, pokemonId } from '../../shared/ui/PokemonCard';
import { Button, ButtonLink, Skeleton, VisuallyHidden } from '../../shared/ui/kit';
import { ArrowRightIcon, ShuffleIcon } from '../../shared/ui/icons';
import { RANDOM_SEED } from '../../config';
import { createSeededRandom, pickRandom } from './Random';
import { useI18n } from '../../i18n';

/**
 * Generator for one suggestion. With VITE_RANDOM_SEED set, a fresh seeded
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
  const { entries } = useCollection();
  const { t, nameOf } = useI18n();
  const [randomPokemon, setRandomPokemon] = useState<IPokemonData>();
  const [announcement, setAnnouncement] = useState('');
  /** "Show another" keeps one generator per spotlight, so a seed gives a repeatable sequence. */
  const anotherRandom = useRef(typeof RANDOM_SEED === 'number' ? createSeededRandom(RANDOM_SEED + 1) : Math.random);

  const free = useMemo(() => {
    const captured = new Set(entries.map((entry) => entry.name));
    return pokemons.filter((pokemon) => !captured.has(pokemon.name));
  }, [entries, pokemons]);

  useEffect(() => {
    setRandomPokemon(pickRandom(free, suggestionRandom()));
  }, [free]);

  /** Another species not captured yet, never the one already shown. */
  const showAnother = () => {
    const next = pickRandom(
      free.filter((pokemon) => pokemon.name !== randomPokemon?.name),
      anotherRandom.current
    );
    if (!next) return;
    setRandomPokemon(next);
    setAnnouncement(t('spotlight.nowShowing', { name: nameOf(next.name, pokemonId(next)) }));
  };

  if (!randomPokemon) {
    return (
      <section className="spotlight spotlight--loading" aria-busy="true" aria-label={t('spotlight.label')}>
        <div className="spotlight__text">
          <Skeleton width="6rem" height="2rem" />
          <Skeleton width="70%" height="4rem" />
          <Skeleton width="10rem" height="3rem" radius="var(--forma-radius-control)" />
        </div>
      </section>
    );
  }

  const id = pokemonId(randomPokemon);
  const number = formatId(id);
  return (
    <section className="spotlight" aria-labelledby="spotlight-name">
      <span className="spotlight__number" aria-hidden="true">
        {number.slice(1)}
      </span>
      <div className="spotlight__text">
        <p className="spotlight__eyebrow">{t('spotlight.eyebrow')}</p>
        <p className="pokemon-id spotlight__id">{number}</p>
        <h2 id="spotlight-name" className="spotlight__name pokemon-name">
          {nameOf(randomPokemon.name, id)}
        </h2>
        <div className="spotlight__types">{renderTypes?.(randomPokemon)}</div>
        <div className="spotlight__actions">
          <ButtonLink to={`/pokemon/${randomPokemon.name}`} size="lg" iconEnd={<ArrowRightIcon />}>
            {t('spotlight.viewDetails')}
          </ButtonLink>
          {free.length > 1 && (
            <Button variant="secondary" size="lg" iconStart={<ShuffleIcon />} onPress={showAnother}>
              {t('spotlight.showAnother')}
            </Button>
          )}
        </div>
        <VisuallyHidden>
          <span aria-live="polite">{announcement}</span>
        </VisuallyHidden>
      </div>
      <div className="spotlight__art">
        <PokemonImage pokemon={randomPokemon} eager decorative className="spotlight__image" />
      </div>
    </section>
  );
};

export default NotCapturedPokemon;
