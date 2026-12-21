import type { FeatureKind, VisualHit } from '@pokedex/core';

const KIND_LABEL: Record<FeatureKind, string> = {
  colour: 'colour',
  shape: 'shape',
  size: 'size',
  habitat: 'habitat',
  kind: 'kind',
  type: 'type',
  name: 'name',
  description: 'description'
};

/** "yellow (colour), golden → yellow (colour)": every fuzzy hit says why. */
export const why = (hit: VisualHit): string[] =>
  hit.matched.map((m) =>
    m.term === m.feature ? `${m.feature} (${KIND_LABEL[m.kind]})` : `${m.term} → ${m.feature} (${KIND_LABEL[m.kind]})`
  );
