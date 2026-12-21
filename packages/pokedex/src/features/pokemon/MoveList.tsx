import React, { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../shared/ui/kit';
import { useT } from '../../i18n';

/** Moves shown before "Show all"; real species learn up to ~100. */
export const MOVES_COLLAPSED = 24;

interface MoveListProps {
  moves: Array<{ move: { name: string } }>;
}

/** A creature's moves in alphabetical order, each linking to its move page. */
const MoveList: React.FC<MoveListProps> = ({ moves }) => {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const t = useT();
  const names = Array.from(new Set(moves.map((m) => m.move.name))).sort((a, b) => a.localeCompare(b));
  const visible = expanded ? names : names.slice(0, MOVES_COLLAPSED);

  return (
    <section className="panel" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>
        {t('moves.title')} <span className="section-count">({names.length})</span>
      </h2>
      {names.length ? (
        <ul id={`${id}-list`} className="pokemon-moves plain-chips">
          {visible.map((name) => (
            <li key={name}>
              <Link className="move-link" to={`/move/${name}`}>
                {name}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t('moves.none')}</p>
      )}
      {names.length > MOVES_COLLAPSED && (
        <div className="section-more">
          <Button
            variant="secondary"
            size="sm"
            aria-expanded={expanded}
            aria-controls={`${id}-list`}
            onPress={() => setExpanded(!expanded)}
          >
            {expanded ? t('moves.showFewer') : t('moves.showAll', { count: names.length })}
          </Button>
        </div>
      )}
    </section>
  );
};

export default MoveList;
