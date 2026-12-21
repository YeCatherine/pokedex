import React, { useId } from 'react';
import { FACET_IDS, type FacetCounts, type FacetId, type FacetSelection } from '@pokedex/core';
import { useExploreStrings } from './strings';

/** Swatches for PokeAPI's colour names. */
const SWATCH: Record<string, string> = {
  black: '#1f1f1f',
  blue: '#3b6fd8',
  brown: '#8a5a33',
  gray: '#9a9a9a',
  green: '#3f9b4a',
  pink: '#e889b5',
  purple: '#8a55c9',
  red: '#d9452f',
  white: '#f4f4f4',
  yellow: '#f2cf3a'
};

interface FacetPanelProps {
  values: Record<FacetId, string[]>;
  counts: FacetCounts;
  /** Selected and interpreted values together. */
  active: FacetSelection;
  onToggle: (facet: FacetId, value: string) => void;
  /** True while the visual index loads: looks facets are not known yet. */
  loading?: boolean;
  /** True when the visual index failed: only number and capture facets exist. */
  unavailable?: boolean;
}

/**
 * The facet checkboxes. Each count applies every other active facet, so it
 * says how many species ticking that value would show. Values with no
 * species are hidden unless they are active (then they can be unticked).
 */
const FacetPanel: React.FC<FacetPanelProps> = ({ values, counts, active, onToggle, loading, unavailable }) => {
  const id = useId();
  const STRINGS = useExploreStrings();
  const { valueLabel } = STRINGS;
  return (
    <div className="facets">
      {loading && <p className="facets__note">{STRINGS.filtersLoading}</p>}
      {unavailable && <p className="facets__note">{STRINGS.filtersUnavailable}</p>}
      {FACET_IDS.map((facet) => {
        const selected = active[facet] ?? [];
        const shown = values[facet].filter((v) => (counts[facet][v] ?? 0) > 0 || selected.includes(v));
        // Active values the catalogue does not have (a stale link) still get a box to untick.
        for (const v of selected) if (!shown.includes(v)) shown.push(v);
        if (!shown.length) return null;
        return (
          <fieldset key={facet} className="facet" data-facet={facet}>
            <legend className="facet__legend">{STRINGS.facetLegend[facet]}</legend>
            <ul className="facet__options">
              {shown.map((value) => {
                const inputId = `${id}-${facet}-${value}`;
                const count = counts[facet][value] ?? 0;
                return (
                  <li key={value}>
                    <input
                      id={inputId}
                      className="facet__checkbox"
                      type="checkbox"
                      checked={selected.includes(value)}
                      onChange={() => onToggle(facet, value)}
                    />
                    <label htmlFor={inputId} className="facet__option">
                      {facet === 'color' && (
                        <span className="facet__swatch" style={{ background: SWATCH[value] }} aria-hidden="true" />
                      )}
                      <span className="facet__label">{valueLabel(facet, value)}</span>
                      <span className="facet__count">{count}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        );
      })}
    </div>
  );
};

export default FacetPanel;
