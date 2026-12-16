import React, { useId, useState } from 'react';
import { COMPARE_MAX, CompareProps } from '../../contracts/compare';
import { useCompareData, CompareColumn } from './useCompareData';
import { bestIndexes, listNames } from './compareModel';
import TypeChips from '../../Components/UI/TypeChips';
import { statLabel } from '../../Components/UI/StatTable';
import { Button, EmptyState, Skeleton } from '../../Components/UI/kit';
import { CloseIcon } from '../../Components/Layout/icons';
import './compare.css';

/** PokeAPI height is in decimetres and weight in hectograms. */
const metres = (dm: number) => `${(dm / 10).toLocaleString('en', { maximumFractionDigits: 1 })} m`;
const kilograms = (hg: number) => `${(hg / 10).toLocaleString('en', { maximumFractionDigits: 1 })} kg`;

/** Stat order of the rows: the first loaded creature's, falling back to PokeAPI's. */
const DEFAULT_STATS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'];

type Row = { key: string; label: string; values: Array<number | undefined>; render: (value: number) => React.ReactNode };

const valuesOf = (columns: CompareColumn[], pick: (c: Extract<CompareColumn, { status: 'ready' }>['creature']) => number | undefined) =>
  columns.map((column) => (column.status === 'ready' ? pick(column.creature) : undefined));

const Cell: React.FC<{ column: CompareColumn; best: boolean; children?: React.ReactNode }> = ({ column, best, children }) => {
  if (column.status === 'loading') return <td><Skeleton width="3ch"/></td>;
  if (column.status !== 'ready') return <td className="muted">–</td>;
  return (
    <td className={best ? 'is-best' : undefined}>
      {children}
      {best && <span className="visually-hidden">(highest)</span>}
    </td>
  );
};

/**
 * Side-by-side comparison of up to COMPARE_MAX creatures as one table:
 * a column per creature, a row header per property, the highest value of
 * each stat marked in text as well as colour. Selection changes go to the
 * host through onChange.
 */
const Compare: React.FC<CompareProps> = ({ names, options, load, onChange, renderCreatureLink }) => {
  const { columns, retry } = useCompareData(names, load);
  const [choice, setChoice] = useState('');
  const pickerId = useId();
  const full = names.length >= COMPARE_MAX;
  const addable = options.filter((name) => !names.includes(name));
  const selected = choice && addable.includes(choice) ? choice : '';

  const picker = (
    <form
      className="compare-picker"
      onSubmit={(event) => {
        event.preventDefault();
        if (selected && !full) {
          onChange([...names, selected]);
          setChoice('');
        }
      }}
    >
      <div className="compare-picker__row">
        <label className="select-field">
          <span className="select-field__label">Add a species</span>
          <select value={selected} disabled={full} aria-describedby={`${pickerId}-hint`} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose…</option>
            {addable.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <button type="submit" className="ui-button ui-button--primary ui-button--md" disabled={full || !selected}>Add</button>
      </div>
      <p id={`${pickerId}-hint`} className="muted compare-picker__hint">
        {full ? `Remove one to add another (up to ${COMPARE_MAX}).` : names.length === 1 ? 'Add another species to compare.' : `Compare up to ${COMPARE_MAX} species.`}
      </p>
    </form>
  );

  if (!names.length) {
    return (
      <div className="compare">
        <EmptyState title="Pick species to compare" description={`Choose up to ${COMPARE_MAX} species to see their stats side by side.`}/>
        {picker}
      </div>
    );
  }

  const ready = columns.flatMap((c) => (c.status === 'ready' ? [c.creature] : []));
  const statNames = ready[0]?.stats.map((s) => s.name) ?? DEFAULT_STATS;
  const rows: Row[] = [
    { key: 'height', label: 'Height', values: valuesOf(columns, (c) => c.height), render: metres },
    { key: 'weight', label: 'Weight', values: valuesOf(columns, (c) => c.weight), render: kilograms },
    ...statNames.map((stat) => ({
      key: stat,
      label: statLabel(stat),
      values: valuesOf(columns, (c) => c.stats.find((s) => s.name === stat)?.value),
      render: (value: number) => value
    }))
  ];
  const totals = valuesOf(columns, (c) => c.stats.reduce((sum, s) => sum + s.value, 0));
  const busy = columns.some((c) => c.status === 'loading');

  return (
    <div className="compare">
      {picker}
      <div className="table-scroll" role="region" aria-label="Comparison table" tabIndex={0}>
        <table className="compare-table" aria-busy={busy || undefined}>
          <caption>Comparing {listNames(names)}</caption>
          <thead>
            <tr>
              <td/>
              {columns.map((column) => (
                <th key={column.name} scope="col">
                  <span className="compare-name">{column.status === 'ready' ? renderCreatureLink(column.name, column.name) : column.name}</span>
                  {column.status === 'missing' && <span className="compare-status">Not found</span>}
                  {column.status === 'error' && (
                    <span className="compare-status">
                      Couldn&apos;t load.{' '}
                      <Button variant="secondary" size="sm" onPress={() => retry(column.name)}>Try again</Button>
                    </span>
                  )}
                  <button
                    type="button"
                    className="icon-button compare-remove"
                    aria-label={`Remove ${column.name} from the comparison`}
                    onClick={() => onChange(names.filter((n) => n !== column.name))}
                  >
                    <CloseIcon/>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Types</th>
              {columns.map((column) => (
                <Cell key={column.name} column={column} best={false}>
                  {column.status === 'ready' && <TypeChips types={column.creature.types}/>}
                </Cell>
              ))}
            </tr>
            {rows.map((row) => {
              const best = bestIndexes(row.values);
              return (
                <tr key={row.key}>
                  <th scope="row">{row.label}</th>
                  {columns.map((column, i) => (
                    <Cell key={column.name} column={column} best={best.includes(i)}>
                      {row.values[i] !== undefined && row.render(row.values[i] as number)}
                    </Cell>
                  ))}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              {columns.map((column, i) => (
                <Cell key={column.name} column={column} best={bestIndexes(totals).includes(i)}>
                  {totals[i]}
                </Cell>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};

export default Compare;
