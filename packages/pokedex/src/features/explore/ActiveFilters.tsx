import React from 'react';
import { FACET_IDS, type FacetId, type FacetSelection, type Interpretation } from '@pokedex/core';
import { Button, Chip } from '../../Components/UI/kit';
import { useExploreStrings } from './strings';

interface ActiveFiltersProps {
  interpreted: Interpretation[];
  selected: FacetSelection;
  onRemoveInterpretation: (interpretation: Interpretation) => void;
  onRemoveFacet: (facet: FacetId, value: string) => void;
  onClearAll: () => void;
}

/**
 * What the search applies: the facets read from the query ("Understood as:
 * Type: Electric · Looks like: mouse") and the ticked ones, each removable,
 * plus one button that clears them all.
 */
const ActiveFilters: React.FC<ActiveFiltersProps> = ({
  interpreted,
  selected,
  onRemoveInterpretation,
  onRemoveFacet,
  onClearAll
}) => {
  const STRINGS = useExploreStrings();
  const { chipLabel, interpretationLabel } = STRINGS;
  const ticked = FACET_IDS.flatMap((facet) => (selected[facet] ?? []).map((value) => ({ facet, value })));
  if (!interpreted.length && !ticked.length) return null;
  return (
    <div className="explore-chips" role="group" aria-label={STRINGS.activeFilters}>
      {interpreted.length > 0 && (
        <span className="explore-chips__lead" id="explore-understood">
          {STRINGS.understoodAs}
        </span>
      )}
      {interpreted.map((i) => (
        <Chip
          key={`q-${i.kind}-${i.value}-${i.start}`}
          className="explore-chip explore-chip--understood"
          label={interpretationLabel(i)}
          onRemove={() => onRemoveInterpretation(i)}
        />
      ))}
      {ticked.map(({ facet, value }) => (
        <Chip
          key={`f-${facet}-${value}`}
          className="explore-chip"
          label={chipLabel(facet, value)}
          onRemove={() => onRemoveFacet(facet, value)}
        />
      ))}
      <Button variant="ghost" size="sm" onPress={onClearAll}>
        {STRINGS.clearAll}
      </Button>
    </div>
  );
};

export default ActiveFilters;
