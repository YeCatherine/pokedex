import React from 'react';
import usePokemonCapture from '../../Hooks/usePokemonCapture';
import PokemonGrid from '../UI/PokemonGrid';
import { ButtonLink, EmptyState } from '../UI/kit';

/** The species the user has captured. */
const CollectionPage: React.FC = () => {
  const { capturedPokemons } = usePokemonCapture();

  if (!capturedPokemons.length) {
    return (
      <div className="page collection-page">
        <EmptyState
          level={1}
          title="Nothing captured yet"
          description="Use the bookmark on any species to keep it in your collection."
          action={<ButtonLink to="/">Explore species</ButtonLink>}
        />
      </div>
    );
  }

  return (
    <div className="page collection-page">
      <div className="page-heading">
        <h1>Collection</h1>
        <p className="page-heading__meta">{capturedPokemons.length === 1 ? '1 species' : `${capturedPokemons.length} species`}</p>
      </div>
      <PokemonGrid pokemons={capturedPokemons}/>
    </div>
  );
};

export default CollectionPage;
