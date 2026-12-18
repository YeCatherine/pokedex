import React, { useMemo } from 'react';
import useCollection from '../../Hooks/useCollection';
import useCardTypes from '../../Hooks/useCardTypes';
import PokemonGrid from '../UI/PokemonGrid';
import { ButtonLink, PageState } from '../UI/kit';
import IPokemonData from '../../Types/IPokemonData';

const NOT_SAVED = "Your collection can't be saved on this device, so captures last until you close this page.";
const LOCKED =
  'This device has a collection saved by a newer version of the app. It is kept as it is; captures made here last until you close this page.';

/** The species the user has captured, in capture order. */
const CollectionPage: React.FC = () => {
  const { entries, persistent, locked } = useCollection();
  const pokemons = useMemo(
    () => entries.map((entry) => ({ name: entry.name, id: entry.id, url: '' }) as unknown as IPokemonData),
    [entries]
  );
  const types = useCardTypes(useMemo(() => entries.map((entry) => entry.name), [entries]));
  const notice = !persistent && (
    <p className="notice notice--warning" role="status">
      {locked ? LOCKED : NOT_SAVED}
    </p>
  );

  if (!entries.length) {
    return (
      <div className="page collection-page">
        {notice}
        <PageState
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
        <p className="page-heading__meta">{entries.length === 1 ? '1 species' : `${entries.length} species`}</p>
      </div>
      {notice}
      <PokemonGrid pokemons={pokemons} types={types} />
    </div>
  );
};

export default CollectionPage;
