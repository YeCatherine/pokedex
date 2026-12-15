import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import EvolutionChain from '../UI/EvolutionChain';
import { useGlobalContext } from '../../Services/Context';
import PokemonImage from '../UI/PokemonImage';
import CaptureButton from '../UI/CaptureButton';
import TypeChips from '../UI/TypeChips';
import { formatId } from '../UI/PokemonCard';
import LoadError from '../UI/LoadError';
import { EmptyState, Skeleton } from '../UI/kit';
import { loadPokemonDetail, PokemonDetail } from '../../Services/pokedexData';
import { DataError, toDataError } from '../../Services/DataError';

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; error: DataError }
  | { status: 'not_found' }
  | { status: 'ready'; detail: PokemonDetail };

/** Highest base stat in the main series; the stat bars are scaled to it. */
const MAX_BASE_STAT = 255;

/** PokeAPI height is in decimetres and weight in hectograms. */
const metres = (decimetres: string | number) => `${(Number(decimetres) / 10).toLocaleString('en', { maximumFractionDigits: 1 })} m`;
const kilograms = (hectograms: string | number) => `${(Number(hectograms) / 10).toLocaleString('en', { maximumFractionDigits: 1 })} kg`;

/** One creature: artwork, number, name, types, stats, profile, evolution and moves. */
const PokemonPage: React.FC = () => {
  const params = useParams<{ name: string }>();
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { language } = useGlobalContext();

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
          <div className="detail-hero__art"><Skeleton height="100%" radius="var(--forma-radius-card)"/></div>
          <div className="detail-hero__text">
            <Skeleton width="4rem" height="1.5rem"/>
            <Skeleton width="60%" height="3.5rem"/>
          </div>
        </section>
      </div>
    );
  }
  if (state.status === 'error') {
    return <LoadError title={`Couldn't load "${params.name}"`} error={state.error} onRetry={() => setAttempt(attempt + 1)}/>;
  }
  if (state.status === 'not_found') {
    return (
      <div className="page not-found">
        <EmptyState level={1} tone="warning" title={`No Pokémon called "${params.name}"`} action={<Link to="/">Back to the list</Link>}/>
      </div>
    );
  }

  const { pokemon, species: pokemonSpecies, warnings } = state.detail;
  const name = (pokemonSpecies?.names as Array<{ name: string; language?: { name: string } }> | undefined)
    ?.find(n => n.language?.name === language)?.name || params.name;

  return (
    <article className="page detail-page pokemon">
      <section className="detail-hero">
        <div className="detail-hero__art">
          <PokemonImage pokemon={pokemon} eager decorative className="detail-hero__image pokemon-main-image"/>
        </div>
        <div className="detail-hero__text">
          <p className="pokemon-id detail-hero__id">{formatId(pokemon.id)}</p>
          <h1 className="detail-hero__name">{name}</h1>
          <TypeChips types={pokemon.types.map((t) => t.type.name)} className="pokemon-types"/>
          <div className="detail-hero__actions">
            <CaptureButton pokemon={pokemon}/>
          </div>
        </div>
      </section>

      {warnings.map(warning => (
        <p key={warning} className="notice notice--warning partial-warning" role="status">{warning}</p>
      ))}

      <div className="detail-grid">
        <section className="panel" aria-labelledby="stats-title">
          <h2 id="stats-title">Base stats</h2>
          <ul className="pokemon-base-stats stat-list">
            {pokemon.stats.map(st => (
              <li key={st.stat.name} className="stat">
                <span className="stat__name">{st.stat.name}</span>
                <span className="stat__bar" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, (Number(st.base_stat) / MAX_BASE_STAT) * 100)}%` }}/>
                </span>
                <span className="stat__value">{st.base_stat}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel" aria-labelledby="profile-title">
          <h2 id="profile-title">Profile</h2>
          <dl className="pokemon-properties facts">
            <div><dt>Height</dt><dd>{metres(pokemon.height)}</dd></div>
            <div><dt>Weight</dt><dd>{kilograms(pokemon.weight)}</dd></div>
          </dl>
          <h3>Abilities</h3>
          <ul className="pokemon-abilities plain-chips">
            {pokemon.abilities.map(ability => (
              <li key={ability.ability.name} className="ui-chip">{ability.ability.name}</li>
            ))}
          </ul>
        </section>
      </div>

      {pokemonSpecies && <EvolutionChain pokemon={pokemon} pokemonSpecies={pokemonSpecies}/>}

      <section className="panel" aria-labelledby="moves-title">
        <h2 id="moves-title">Moves</h2>
        {pokemon.moves.length ? (
          <ul className="pokemon-moves plain-chips">
            {pokemon.moves.map(move => (
              <li key={move.move.name}>
                <Link className="ui-chip ui-chip--link" to={`/move/${move.move.name}`}>{move.move.name}</Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">This species learns no moves.</p>
        )}
      </section>
    </article>
  );
};

export default PokemonPage;
