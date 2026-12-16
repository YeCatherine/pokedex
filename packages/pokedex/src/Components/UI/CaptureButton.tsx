import React from 'react';
import useCollection from '../../Hooks/useCollection';
import { getIdFromURL } from '../../Services/Common';
import IPokemonSimpleComponent from '../../Types/IPokemonSimpleComponent';

/**
 * Adds the Pokémon to the collection or releases it. A toggle button: its
 * name stays "Capture <name>" and aria-pressed says whether it is captured.
 */
const CaptureButton: React.FC<IPokemonSimpleComponent> = ({ pokemon }) => {
  const { isCaptured, toggle } = useCollection();
  const captured = isCaptured(pokemon.name);
  const id = typeof pokemon.id === 'number' ? pokemon.id : getIdFromURL(pokemon.url);
  return (
    <button
      type="button"
      className="icon-button capture-button"
      aria-pressed={captured}
      aria-label={`Capture ${pokemon.name}`}
      title={captured ? `Release ${pokemon.name}` : `Capture ${pokemon.name}`}
      onClick={() => toggle({ name: pokemon.name, id: typeof id === 'number' && !Number.isNaN(id) ? id : undefined })}
    >
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" strokeWidth="2" strokeLinejoin="round" stroke="currentColor" fill={captured ? 'currentColor' : 'none'}>
        <path d="M6 3h12v18l-6-4.5L6 21z"/>
      </svg>
    </button>
  );
};

export default CaptureButton;
