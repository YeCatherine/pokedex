import React from 'react';
import { useT, type MessageKey } from '../../i18n';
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

/** A type's name in the chosen language (type.* keys); a type the app does not know stays as it came. */
const typeName = (t: ReturnType<typeof useT>, type: string): string => {
  const key = `type.${type}`;
  const text = t(key as MessageKey);
  return !text || text === key ? type : text;
};

/** The creature's types as a list of chips; data, class and hue keep the English type name. */
const TypeChips: React.FC<TypeChipsProps> = ({ types, className = '' }) => {
  const t = useT();
  return (
    <ul className={`type-chips ${className}`.trim()} aria-label={t('types.label')}>
      {types.map((type) => (
        <li
          key={type}
          className="type-chip"
          data-type={type}
          style={{ '--type-hue': typeHue(type) } as React.CSSProperties}
        >
          <Chip label={typeName(t, type)} icon={<span className="type-chip__dot" />} />
        </li>
      ))}
    </ul>
  );
};

export default TypeChips;
