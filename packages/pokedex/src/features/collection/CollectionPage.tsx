import React, { useMemo } from 'react';
import useCollection from '../../shared/hooks/useCollection';
import useCardTypes from '../../shared/hooks/useCardTypes';
import PokemonGrid from '../../shared/ui/PokemonGrid';
import { ButtonLink, PageState } from '../../shared/ui/kit';
import IPokemonData from '../../Types/IPokemonData';
import { useI18n } from '../../i18n';

/** The species the user has captured, in capture order. */
const CollectionPage: React.FC = () => {
  const { entries, persistent, locked } = useCollection();
  const { t, plural } = useI18n();
  const pokemons = useMemo(
    () => entries.map((entry) => ({ name: entry.name, id: entry.id, url: '' }) as unknown as IPokemonData),
    [entries]
  );
  const types = useCardTypes(useMemo(() => entries.map((entry) => entry.name), [entries]));
  const notice = !persistent && (
    <p className="notice notice--warning" role="status">
      {t(locked ? 'collection.locked' : 'collection.notSaved')}
    </p>
  );

  if (!entries.length) {
    return (
      <div className="page collection-page">
        {notice}
        <PageState
          title={t('collection.emptyTitle')}
          description={t('collection.emptyDescription')}
          action={<ButtonLink to="/">{t('collection.explore')}</ButtonLink>}
        />
      </div>
    );
  }

  return (
    <div className="page collection-page">
      <div className="page-heading">
        <h1>{t('collection.title')}</h1>
        <p className="page-heading__meta">{plural('collection.count', entries.length)}</p>
      </div>
      {notice}
      <PokemonGrid pokemons={pokemons} types={types} />
    </div>
  );
};

export default CollectionPage;
