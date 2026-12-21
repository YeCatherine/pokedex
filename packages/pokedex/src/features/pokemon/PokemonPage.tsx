import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PokemonImage from '../../shared/ui/PokemonImage';
import CaptureButton from '../../shared/ui/CaptureButton';
import TypeChips from '../../shared/ui/TypeChips';
import { formatId } from '../../shared/ui/PokemonCard';
import LoadError from '../../shared/ui/LoadError';
import { ButtonLink, Chip, PageState, Skeleton } from '../../shared/ui/kit';
import { loadPokemonDetail, PokemonDetail } from '../../shared/data/pokedexData';
import { DataError, toDataError } from '@pokedex/core';
import StatTable from '../../shared/ui/StatTable';
import MoveList from './MoveList';
import BackButton from './BackButton';
import EvolutionExplorer, { EvolutionNeighbours } from './EvolutionExplorer';
import { useEvolutionChain } from './useEvolutionChain';
import { useI18n } from '../../i18n';

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; error: DataError }
  | { status: 'not_found' }
  | { status: 'ready'; detail: PokemonDetail };

/** One creature: artwork, number, name, types, stats, profile, evolution and moves. */
const PokemonPage: React.FC = () => {
  const params = useParams<{ name: string }>();
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { language, t, nameOf, formatUnit } = useI18n();
  const detail = state.status === 'ready' ? state.detail : undefined;
  const evolution = useEvolutionChain(detail?.species?.evolution_chain?.url);

  useEffect(() => {
    if (!params.name) {
      return undefined;
    }
    let current = true;
    setState({ status: 'loading' });
    loadPokemonDetail(params.name)
      .then((detail) => current && setState(detail ? { status: 'ready', detail } : { status: 'not_found' }))
      .catch((error) => current && setState({ status: 'error', error: toDataError(error) }));
    return () => {
      current = false;
    };
  }, [params.name, attempt]);

  if (state.status === 'loading') {
    return (
      <div className="page detail-page" aria-busy="true">
        <section className="detail-hero detail-hero--loading">
          <div className="detail-hero__art">
            <Skeleton height="100%" radius="var(--forma-radius-card)" />
          </div>
          <div className="detail-hero__text">
            <Skeleton width="4rem" height="1.5rem" />
            <Skeleton width="60%" height="3.5rem" />
          </div>
        </section>
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <LoadError
        title={t('common.couldNotLoad', { name: params.name ?? '' })}
        error={state.error}
        onRetry={() => setAttempt(attempt + 1)}
      />
    );
  }
  if (state.status === 'not_found') {
    return (
      <div className="page not-found">
        <PageState
          tone="warning"
          title={t('detail.notFound', { name: params.name ?? '' })}
          action={<Link to="/">{t('common.backToList')}</Link>}
        />
      </div>
    );
  }

  const { pokemon, species: pokemonSpecies, warnings } = state.detail;
  // The species' own names first (they come with the page); then the shared table; then the PokeAPI name.
  const ownName = (pokemonSpecies?.names as Array<{ name: string; language?: { name: string } }> | undefined)?.find(
    (n) => n.language?.name.toLowerCase() === language.toLowerCase()
  )?.name;
  const tableName = nameOf(pokemon.name, pokemon.id);
  const name = ownName || (tableName !== pokemon.name ? tableName : undefined) || params.name || pokemon.name;

  return (
    <article className="page detail-page pokemon">
      <BackButton />
      <section className="detail-hero">
        <div className="detail-hero__art">
          <PokemonImage pokemon={pokemon} eager decorative className="detail-hero__image pokemon-main-image" />
        </div>
        <div className="detail-hero__text">
          <p className="pokemon-id detail-hero__id">{formatId(pokemon.id)}</p>
          <h1 className="detail-hero__name">{name}</h1>
          <TypeChips types={pokemon.types.map((t) => t.type.name)} className="pokemon-types" />
          {evolution.status === 'ready' && <EvolutionNeighbours stages={evolution.stages} current={pokemon.name} />}
          <div className="detail-hero__actions">
            <CaptureButton pokemon={pokemon} />
            <ButtonLink variant="secondary" to={`/compare?names=${pokemon.name}`}>
              {t('detail.compare')}
            </ButtonLink>
          </div>
        </div>
      </section>

      {warnings.map((warning) => (
        <p key={warning} className="notice notice--warning partial-warning" role="status">
          {warning}
        </p>
      ))}

      <div className="detail-grid">
        <section className="panel" aria-labelledby="stats-title">
          <h2 id="stats-title">{t('detail.baseStats')}</h2>
          <StatTable creature={name} stats={pokemon.stats} />
        </section>

        <section className="panel" aria-labelledby="profile-title">
          <h2 id="profile-title">{t('detail.profile')}</h2>
          <dl className="pokemon-properties facts">
            <div>
              <dt>{t('detail.height')}</dt>
              {/* PokeAPI height is in decimetres and weight in hectograms. */}
              <dd>{formatUnit(Number(pokemon.height) / 10, 'meter')}</dd>
            </div>
            <div>
              <dt>{t('detail.weight')}</dt>
              <dd>{formatUnit(Number(pokemon.weight) / 10, 'kilogram')}</dd>
            </div>
          </dl>
          <h3>{t('detail.abilities')}</h3>
          <ul className="pokemon-abilities plain-chips">
            {pokemon.abilities.map((ability) => (
              <li key={ability.ability.name}>
                <Chip label={ability.ability.name} />
              </li>
            ))}
          </ul>
        </section>
      </div>

      <EvolutionExplorer evolution={evolution} current={pokemon.name} />

      <MoveList moves={pokemon.moves} />
    </article>
  );
};

export default PokemonPage;
