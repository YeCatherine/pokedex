import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGlobalContext } from '../../Services/Context';
import PokemonImage from '../UI/PokemonImage';
import CaptureButton from '../UI/CaptureButton';
import TypeChips from '../UI/TypeChips';
import { formatId } from '../UI/PokemonCard';
import LoadError from '../UI/LoadError';
import { ButtonLink, Chip, PageState, Skeleton } from '../UI/kit';
import { loadPokemonDetail, PokemonDetail } from '../../Services/pokedexData';
import { DataError, toDataError } from '../../Services/DataError';
import StatTable from '../UI/StatTable';
import MoveList from '../UI/MoveList';
import BackButton from '../UI/BackButton';
import EvolutionExplorer, { EvolutionNeighbours } from '../UI/EvolutionExplorer';
import { useEvolutionChain } from '../../Hooks/useEvolutionChain';

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; error: DataError }
  | { status: 'not_found' }
  | { status: 'ready'; detail: PokemonDetail };

/** PokeAPI height is in decimetres and weight in hectograms. */
const metres = (decimetres: string | number) =>
  `${(Number(decimetres) / 10).toLocaleString('en', { maximumFractionDigits: 1 })} m`;
const kilograms = (hectograms: string | number) =>
  `${(Number(hectograms) / 10).toLocaleString('en', { maximumFractionDigits: 1 })} kg`;

/** One creature: artwork, number, name, types, stats, profile, evolution and moves. */
const PokemonPage: React.FC = () => {
  const params = useParams<{ name: string }>();
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { language } = useGlobalContext();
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
      <LoadError title={`Couldn't load "${params.name}"`} error={state.error} onRetry={() => setAttempt(attempt + 1)} />
    );
  }
  if (state.status === 'not_found') {
    return (
      <div className="page not-found">
        <PageState
          tone="warning"
          title={`No Pokémon called "${params.name}"`}
          action={<Link to="/">Back to the list</Link>}
        />
      </div>
    );
  }

  const { pokemon, species: pokemonSpecies, warnings } = state.detail;
  const name =
    (pokemonSpecies?.names as Array<{ name: string; language?: { name: string } }> | undefined)?.find(
      (n) => n.language?.name === language
    )?.name || params.name;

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
              Compare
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
          <h2 id="stats-title">Base stats</h2>
          <StatTable creature={name} stats={pokemon.stats} />
        </section>

        <section className="panel" aria-labelledby="profile-title">
          <h2 id="profile-title">Profile</h2>
          <dl className="pokemon-properties facts">
            <div>
              <dt>Height</dt>
              <dd>{metres(pokemon.height)}</dd>
            </div>
            <div>
              <dt>Weight</dt>
              <dd>{kilograms(pokemon.weight)}</dd>
            </div>
          </dl>
          <h3>Abilities</h3>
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
