import React from 'react';
import { MessageKey, useT } from '../../i18n';

/** Highest base stat in the main series; the bars are scaled to it. */
export const MAX_BASE_STAT = 255;

const LABELS: Record<string, string> = {
  hp: 'HP',
  attack: 'Attack',
  defense: 'Defense',
  'special-attack': 'Special attack',
  'special-defense': 'Special defense',
  speed: 'Speed'
};

/** "special-attack" -> "Special attack"; unknown stats keep their words. */
export const statLabel = (name: string): string =>
  LABELS[name] ?? name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** The stat's name in the UI language; stats without a translation fall back to statLabel. */
const useStatLabel = () => {
  const t = useT();
  return (name: string) => (name in LABELS ? t(`stat.${name}` as MessageKey) : statLabel(name));
};

interface StatTableProps {
  /** Shown in the caption, e.g. "Base stats of Fernlynx". */
  creature: string;
  stats: Array<{ stat: { name: string }; base_stat: string | number }>;
}

/**
 * Base stats as a real table (caption, column headers, a row header per
 * stat, the total in the footer) so screen readers announce "Attack, 84".
 * The bars are decoration next to the number and hidden from assistive tech.
 */
const StatTable: React.FC<StatTableProps> = ({ creature, stats }) => {
  const t = useT();
  const label = useStatLabel();
  const total = stats.reduce((sum, s) => sum + Number(s.base_stat || 0), 0);
  return (
    <table className="stat-table pokemon-base-stats">
      <caption className="visually-hidden">{t('stats.caption', { name: creature })}</caption>
      <thead>
        <tr>
          <th scope="col">{t('stats.stat')}</th>
          <th scope="col">{t('stats.value')}</th>
        </tr>
      </thead>
      <tbody>
        {stats.map((s) => (
          <tr key={s.stat.name} className="stat">
            <th scope="row" className="stat__name">
              {label(s.stat.name)}
            </th>
            <td className="stat__cell">
              <span className="stat__value">{s.base_stat}</span>
              <span className="stat__bar" aria-hidden="true">
                <span style={{ width: `${Math.min(100, (Number(s.base_stat) / MAX_BASE_STAT) * 100)}%` }} />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" className="stat__name">
            {t('stats.total')}
          </th>
          <td className="stat__cell">
            <span className="stat__value">{total}</span>
          </td>
        </tr>
      </tfoot>
    </table>
  );
};

export default StatTable;
