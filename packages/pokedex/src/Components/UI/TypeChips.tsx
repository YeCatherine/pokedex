import React from 'react';
import { Chip } from './kit';

/**
 * Accent hue per creature type (PokeAPI types and the fixture catalogue's).
 * The hue only colours the chip's dot and border; the label keeps the
 * theme's text colour, so contrast does not depend on the type.
 */
const TYPE_HUES: Record<string, string> = {
  normal: '#A8A29E',
  fire: '#FB923C',
  ember: '#FB923C',
  water: '#38BDF8',
  grass: '#84CC16',
  forest: '#84CC16',
  electric: '#FACC15',
  spark: '#FACC15',
  ice: '#67E8F9',
  crystal: '#C084FC',
  fighting: '#F87171',
  poison: '#C084FC',
  ground: '#D6A35C',
  earth: '#D6A35C',
  flying: '#93C5FD',
  air: '#93C5FD',
  cloud: '#BAE6FD',
  psychic: '#F472B6',
  bug: '#A3E635',
  rock: '#C8A26B',
  ghost: '#A78BFA',
  shade: '#A78BFA',
  dragon: '#818CF8',
  dark: '#78716C',
  steel: '#94A3B8',
  fairy: '#F9A8D4'
};

export const typeHue = (type: string): string => TYPE_HUES[type] ?? 'var(--forma-color-border-strong)';

interface TypeChipsProps {
  types: string[];
  className?: string;
}

/** The creature's types as a list of chips. */
const TypeChips: React.FC<TypeChipsProps> = ({ types, className = '' }) => (
  <ul className={`type-chips ${className}`.trim()} aria-label="Types">
    {types.map((type) => (
      <li key={type}>
        <Chip
          label={type}
          className="type-chip"
          style={{ '--type-hue': typeHue(type) } as React.CSSProperties}
          icon={<span className="type-chip__dot" aria-hidden="true"/>}
        />
      </li>
    ))}
  </ul>
);

export default TypeChips;
