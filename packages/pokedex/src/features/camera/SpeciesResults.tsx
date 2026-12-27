import React, { useEffect, useState } from 'react';
import type { VisualIndex } from '@pokedex/core';
import PokemonCard from '../../shared/ui/PokemonCard';
import { API_BASE_URL } from '../../config';
import { loadVisualIndex } from '../describe/useVisualIndex';

/** Species number -> PokeAPI name (the route slug), from the index the Describe search already ships. */
const useSlugs = () => {
  const [slugs, setSlugs] = useState<Map<number, string>>();
  useEffect(() => {
    let live = true;
    loadVisualIndex().then(
      (index: VisualIndex) => live && setSlugs(new Map(index.entries.map((e) => [e.id, e.name]))),
      () => live && setSlugs(new Map())
    );
    return () => {
      live = false;
    };
  }, []);
  return slugs;
};

interface SpeciesResultsProps {
  speciesIds: number[];
  label: string;
}

/** Ranked species as the app's usual creature cards (name link, artwork, capture). */
const SpeciesResults: React.FC<SpeciesResultsProps> = ({ speciesIds, label }) => {
  const slugs = useSlugs();
  if (!slugs) return null;
  return (
    <ol className="pokemon-grid camera-results" aria-label={label}>
      {speciesIds.map((id) => {
        const name = slugs.get(id) ?? String(id);
        return (
          <li key={id} data-species-id={id}>
            <PokemonCard pokemon={{ name, id, url: `${API_BASE_URL}pokemon/${id}/` }} />
          </li>
        );
      })}
    </ol>
  );
};

export default SpeciesResults;
