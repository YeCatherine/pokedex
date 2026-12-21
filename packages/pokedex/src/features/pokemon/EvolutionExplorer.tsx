import React from 'react';
import { Link } from 'react-router-dom';
import PokemonImage from '../../shared/ui/PokemonImage';
import { formatId } from '../../shared/ui/PokemonCard';
import { Button } from '../../shared/ui/kit';
import { byDepth, EvolutionStage, neighbours } from '../../shared/data/evolution';
import type { EvolutionState } from './useEvolutionChain';
import { useI18n } from '../../i18n';

const creatureLink = (name: string) => `/pokemon/${name}`;

const EvolutionNode: React.FC<{ stage: EvolutionStage; current: boolean; showFrom: boolean; fromId?: number }> = ({
  stage,
  current,
  showFrom,
  fromId
}) => {
  const { t, nameOf } = useI18n();
  const name = nameOf(stage.name, stage.id);
  return (
    <div
      className={`evolution-node${current ? ' evolution-node--current' : ''}`}
      aria-current={current ? 'page' : undefined}
    >
      <PokemonImage
        pokemon={{ name: stage.name, id: stage.id, url: '' } as never}
        decorative
        className="evolution-node__image"
      />
      <div className="evolution-node__text">
        <p className="pokemon-id">{formatId(stage.id)}</p>
        <p className="pokemon-name">
          {current ? (
            name
          ) : (
            <Link className="evolution-node__link" to={creatureLink(stage.name)}>
              {name}
            </Link>
          )}
        </p>
        {stage.condition && (
          <p className="evolution-node__condition">
            {showFrom && stage.from
              ? t('evolution.conditionFrom', { condition: stage.condition, name: nameOf(stage.from, fromId) })
              : stage.condition}
          </p>
        )}
      </div>
    </div>
  );
};

interface ExplorerProps {
  evolution: EvolutionState & { retry: () => void };
  current: string;
}

/**
 * Every stage of the chain, branches included, grouped by stage. Each other
 * species is a link (a normal history entry, so browser back returns here);
 * the current one is marked and not a link. Hidden for a single-stage chain.
 */
const EvolutionExplorer: React.FC<ExplorerProps> = ({ evolution, current }) => {
  const { t } = useI18n();
  if (evolution.status === 'loading') {
    // Nothing to show yet; marks the page as still loading for scroll restoration.
    return <div className="evolution-pending" aria-busy="true" hidden />;
  }
  if (evolution.status === 'error') {
    return (
      <section className="panel evolution" aria-labelledby="evolution-title">
        <h2 id="evolution-title">{t('evolution.title')}</h2>
        <p className="muted" role="status">
          {t('evolution.failed')}
        </p>
        <Button variant="secondary" size="sm" onPress={evolution.retry}>
          {t('common.tryAgain')}
        </Button>
      </section>
    );
  }
  if (evolution.status !== 'ready' || evolution.stages.length <= 1) {
    return null;
  }
  const rows = byDepth(evolution.stages);
  return (
    <section className="panel evolution" aria-labelledby="evolution-title">
      <h2 id="evolution-title">{t('evolution.title')}</h2>
      <ol className="evolution-stages">
        {rows.map((row, depth) => {
          // "from X" only helps when the previous stage has more than one species.
          const showFrom = (rows[depth - 1]?.length ?? 0) > 1;
          return (
            <li key={depth} className="evolution-stage">
              <p className="evolution-stage__label">
                {depth === 0 ? t('evolution.base') : t('evolution.stage', { n: depth + 1 })}
              </p>
              <ul className="evolution-stage__members">
                {row.map((stage) => (
                  <li key={stage.name}>
                    <EvolutionNode
                      stage={stage}
                      current={stage.name === current}
                      showFrom={showFrom}
                      fromId={evolution.stages.find((s) => s.name === stage.from)?.id}
                    />
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

/** "Evolves from X · Evolves into Y, Z" with links, for the page header. */
export const EvolutionNeighbours: React.FC<{ stages: EvolutionStage[]; current: string }> = ({ stages, current }) => {
  const { from, into } = neighbours(stages, current);
  const { t, nameOf } = useI18n();
  if (!from && !into.length) return null;
  return (
    <p className="evolution-neighbours">
      {from && (
        <span>
          {t('evolution.from')} <Link to={creatureLink(from.name)}>{nameOf(from.name, from.id)}</Link>
        </span>
      )}
      {into.length > 0 && (
        <span>
          {t('evolution.into')}{' '}
          {into.map((stage, i) => (
            <React.Fragment key={stage.name}>
              {i > 0 && ', '}
              <Link to={creatureLink(stage.name)}>{nameOf(stage.name, stage.id)}</Link>
            </React.Fragment>
          ))}
        </span>
      )}
    </p>
  );
};

export default EvolutionExplorer;
