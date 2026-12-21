import React, { useRef } from 'react';
import { COMPARE_MAX, CompareProps } from '../../contracts/compare';
import { useCompareData, CompareColumn } from './useCompareData';
import { bestIndexes } from './compareModel';
import type { MessageKey } from '../../i18n';
import TypeChips from '../../Components/UI/TypeChips';
import { statLabel } from '../../Components/UI/StatTable';
import { Button, IconButton, Skeleton } from '../../Components/UI/kit';
import SpeciesPicker, { SpeciesPickerHandle } from './SpeciesPicker';
import CompareSlots from './CompareSlots';
import { CloseIcon } from '../../Components/Layout/icons';
import { compareWords, type CompareT } from './useCompareWords';
import './compare.css';

/** PokeAPI height is in decimetres and weight in hectograms (numbers formatted by the translator). */
const metres = (t: CompareT) => (dm: number) => t('compare.metres', { value: Math.round(dm) / 10 });
const kilograms = (t: CompareT) => (hg: number) => t('compare.kilograms', { value: Math.round(hg) / 10 });

/** "a, b and c" in the host's language. */
const listOf = (names: string[], t: CompareT) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(t('compare.list.comma'))}${t('compare.list.and')}${names[names.length - 1]}`;

const STATS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'];

/** Stat order of the rows: the first loaded creature's, falling back to PokeAPI's. */
const DEFAULT_STATS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'];

type Row = {
  key: string;
  label: string;
  values: Array<number | undefined>;
  render: (value: number) => React.ReactNode;
};

const valuesOf = (
  columns: CompareColumn[],
  pick: (c: Extract<CompareColumn, { status: 'ready' }>['creature']) => number | undefined
) => columns.map((column) => (column.status === 'ready' ? pick(column.creature) : undefined));

const Cell: React.FC<{ column: CompareColumn; best: boolean; t: CompareT; children?: React.ReactNode }> = ({
  column,
  best,
  t,
  children
}) => {
  if (column.status === 'loading')
    return (
      <td>
        <Skeleton width="3ch" height="1em" />
      </td>
    );
  if (column.status !== 'ready') return <td className="muted">–</td>;
  return (
    <td className={best ? 'is-best' : undefined}>
      {children}
      {best && <span className="visually-hidden">{t('compare.highest')}</span>}
    </td>
  );
};

/**
 * Side-by-side comparison of up to COMPARE_MAX creatures as one table:
 * a column per creature, a row header per property, the highest value of
 * each stat marked in text as well as colour. Selection changes go to the
 * host through onChange.
 */
const Compare: React.FC<CompareProps> = ({
  names,
  options,
  load,
  onChange,
  renderCreatureLink,
  imageFor,
  translate
}) => {
  const t = compareWords(translate);
  const { columns, retry } = useCompareData(names, load);
  const pickerRef = useRef<SpeciesPickerHandle>(null);
  const full = names.length >= COMPARE_MAX;
  const addable = options.filter((name) => !names.includes(name));

  const picker = (
    <div className="compare-picker">
      <SpeciesPicker
        ref={pickerRef}
        label={t('compare.addSpecies')}
        options={addable}
        imageFor={imageFor}
        disabled={full}
        hint={
          full
            ? t('compare.hint.full', { max: COMPARE_MAX })
            : names.length === 1
              ? t('compare.hint.one')
              : t('compare.hint.some', { max: COMPARE_MAX })
        }
        t={t}
        onPick={(name) => {
          if (!full && !names.includes(name)) onChange([...names, name]);
        }}
      />
    </div>
  );

  const slots = (
    <CompareSlots names={names} max={COMPARE_MAX} imageFor={imageFor} onAdd={() => pickerRef.current?.open()} t={t} />
  );

  if (!names.length) {
    return (
      <div className="compare">
        <div className="compare-intro">
          <h2 className="compare-intro__title">{t('compare.intro.title')}</h2>
          <p className="compare-intro__text">{t('compare.intro.text', { max: COMPARE_MAX })}</p>
        </div>
        {slots}
        {picker}
      </div>
    );
  }

  const ready = columns.flatMap((c) => (c.status === 'ready' ? [c.creature] : []));
  const statNames = ready[0]?.stats.map((s) => s.name) ?? DEFAULT_STATS;
  const rows: Row[] = [
    { key: 'height', label: t('detail.height'), values: valuesOf(columns, (c) => c.height), render: metres(t) },
    { key: 'weight', label: t('detail.weight'), values: valuesOf(columns, (c) => c.weight), render: kilograms(t) },
    ...statNames.map((stat) => ({
      key: stat,
      label: STATS.includes(stat) ? t(`stat.${stat}` as MessageKey) : statLabel(stat),
      values: valuesOf(columns, (c) => c.stats.find((s) => s.name === stat)?.value),
      render: (value: number) => value
    }))
  ];
  const totals = valuesOf(columns, (c) => c.stats.reduce((sum, s) => sum + s.value, 0));
  const busy = columns.some((c) => c.status === 'loading');

  return (
    <div className="compare">
      {slots}
      {picker}
      <div className="table-scroll" role="region" aria-label={t('compare.table')} tabIndex={0}>
        <table className="compare-table" aria-busy={busy || undefined}>
          <caption>{t('compare.caption', { names: listOf(names, t) })}</caption>
          <thead>
            <tr>
              <td />
              {columns.map((column) => (
                <th key={column.name} scope="col">
                  <span className="compare-name">
                    {column.status === 'ready' ? renderCreatureLink(column.name, column.name) : column.name}
                  </span>
                  {column.status === 'missing' && <span className="compare-status">{t('compare.notFound')}</span>}
                  {column.status === 'error' && (
                    <span className="compare-status">
                      {t('compare.couldNotLoad')}{' '}
                      <Button variant="secondary" size="sm" onPress={() => retry(column.name)}>
                        {t('compare.tryAgain')}
                      </Button>
                    </span>
                  )}
                  <IconButton
                    variant="ghost"
                    className="compare-remove"
                    label={t('compare.remove', { name: column.name })}
                    icon={<CloseIcon />}
                    onPress={() => onChange(names.filter((n) => n !== column.name))}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{t('compare.types')}</th>
              {columns.map((column) => (
                <Cell key={column.name} column={column} best={false} t={t}>
                  {column.status === 'ready' && <TypeChips types={column.creature.types} />}
                </Cell>
              ))}
            </tr>
            {rows.map((row) => {
              const best = bestIndexes(row.values);
              return (
                <tr key={row.key}>
                  <th scope="row">{row.label}</th>
                  {columns.map((column, i) => (
                    <Cell key={column.name} column={column} best={best.includes(i)} t={t}>
                      {row.values[i] !== undefined && row.render(row.values[i] as number)}
                    </Cell>
                  ))}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t('stats.total')}</th>
              {columns.map((column, i) => (
                <Cell key={column.name} column={column} best={bestIndexes(totals).includes(i)} t={t}>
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
