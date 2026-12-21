import React from 'react';
import { typeHueOf } from '@pokedex/core';
import { useT, type MessageKey } from '../../i18n';
import { Chip } from './kit';

/** The type's hue (shared with the Expo app through @pokedex/core), or the strong border colour. */
export const typeHue = (type: string): string => typeHueOf(type) ?? 'var(--forma-color-border-strong)';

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
