import React from 'react';
import type { CompareT } from './useCompareWords';

interface CompareSlotsProps {
  names: string[];
  max: number;
  imageFor?: (name: string) => string | undefined;
  /** Opens the picker; empty slots call it. */
  onAdd: () => void;
  t: CompareT;
}

/** An original "who is it?" mark for an empty slot: a starburst behind a question mark. */
const MysteryMark: React.FC = () => (
  <svg className="compare-slot__mark" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
    <polygon
      className="compare-slot__burst"
      points="60,4 70,38 104,22 84,52 116,60 84,68 104,98 70,82 60,116 50,82 16,98 36,68 4,60 36,52 16,22 50,38"
    />
    <text x="60" y="78" textAnchor="middle" className="compare-slot__q">
      ?
    </text>
  </svg>
);

const Thumb: React.FC<{ src?: string }> = ({ src }) =>
  src ? <img className="compare-slot__img" src={src} alt="" width={96} height={96} loading="lazy" /> : <MysteryMark />;

/**
 * One card per place in the comparison: filled places show the species
 * (plain text: its link is in the table's column header), empty ones are
 * buttons that open the picker.
 */
const CompareSlots: React.FC<CompareSlotsProps> = ({ names, max, imageFor, onAdd, t }) => (
  <ul className="compare-slots" aria-label={t('compare.slots', { used: names.length, max })}>
    {Array.from({ length: max }, (_, i) => {
      const name = names[i];
      return (
        <li key={name ?? `empty-${i}`} className="compare-slot-item">
          {name ? (
            <div className="compare-slot compare-slot--filled">
              <Thumb src={imageFor?.(name)} />
              <span className="compare-slot__name">{name}</span>
            </div>
          ) : (
            <button type="button" className="compare-slot compare-slot--empty" onClick={onAdd}>
              <MysteryMark />
              <span className="compare-slot__name">{t('compare.addSpecies')}</span>
            </button>
          )}
        </li>
      );
    })}
  </ul>
);

export default CompareSlots;
