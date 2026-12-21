import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PokemonGrid from '../../shared/ui/PokemonGrid';
import LoadError from '../../shared/ui/LoadError';
import { EmptyState, PageState, Skeleton } from '../../shared/ui/kit';
import { loadMove } from '../../shared/data/pokedexData';
import { DataError, toDataError } from '@pokedex/core';
import { MessageKey, useT } from '../../i18n';

type Named = { name: string } | null | undefined;

interface Move {
  power: number | null;
  effect_entries?: Array<{ effect: string; language?: { name: string } }>;
  contest_type?: Named;
  damage_class?: Named;
  generation?: Named;
  target?: Named;
  type?: Named;
  learned_by_pokemon?: Array<{ name: string; url: string }>;
}

type MoveState =
  | { status: 'loading' }
  | { status: 'error'; error: DataError }
  | { status: 'not_found' }
  | { status: 'ready'; move: Move };

const FACTS: Array<[keyof Move, MessageKey]> = [
  ['type', 'move.type'],
  ['damage_class', 'move.damageClass'],
  ['target', 'move.target'],
  ['generation', 'move.generation'],
  ['contest_type', 'move.contestType']
];

/** A move: its effect, facts and the species that learn it. */
const PokemonMovePage: React.FC = () => {
  const params = useParams<{ name: string }>();
  const [state, setState] = useState<MoveState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const t = useT();
  const name = params.name ?? '';

  useEffect(() => {
    if (!params.name) {
      return undefined;
    }
    let current = true;
    setState({ status: 'loading' });
    loadMove(params.name)
      .then(
        (move) =>
          current && setState(move ? { status: 'ready', move: move as unknown as Move } : { status: 'not_found' })
      )
      .catch((error) => current && setState({ status: 'error', error: toDataError(error) }));
    return () => {
      current = false;
    };
  }, [params.name, attempt]);

  if (state.status === 'error') {
    return (
      <LoadError
        title={t('common.couldNotLoad', { name })}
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
          title={t('move.notFound', { name })}
          action={<Link to="/">{t('common.backToList')}</Link>}
        />
      </div>
    );
  }

  const move = state.status === 'ready' ? state.move : undefined;
  const effect = move?.effect_entries?.find((entry) => !entry.language || entry.language.name === 'en')?.effect;
  const learners = move?.learned_by_pokemon ?? [];

  return (
    <article className="page move-page">
      <div className="page-heading">
        <p className="eyebrow">{t('move.eyebrow')}</p>
        <h1>{t('move.heading', { name })}</h1>
      </div>
      {move ? (
        <section className="panel">
          {effect && <p className="move-effect">{effect}</p>}
          <dl className="facts move-facts">
            <div>
              <dt>{t('move.power')}</dt>
              <dd className="move-power">{move.power ?? '—'}</dd>
            </div>
            {FACTS.map(([key, label]) => (
              <div key={key}>
                <dt>{t(label)}</dt>
                <dd>{(move[key] as Named)?.name ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : (
        <section className="panel" aria-busy="true">
          <Skeleton height="1.25rem" />
          <Skeleton width="60%" height="1.25rem" />
        </section>
      )}
      <section aria-labelledby="learners-title">
        <h2 id="learners-title" className="section-title">
          {t('move.learnedBy')}
        </h2>
        {!move ? (
          <PokemonGrid pokemons={[]} loading placeholders={4} />
        ) : learners.length ? (
          <PokemonGrid pokemons={learners} />
        ) : (
          <EmptyState title={t('move.noLearners')} />
        )}
      </section>
    </article>
  );
};

export default PokemonMovePage;
