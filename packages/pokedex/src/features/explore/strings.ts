import type { FacetId, Interpretation } from '@pokedex/core';

/**
 * Every English string of Explore's search, in one place so the i18n layer
 * can take them over. Functions take the values they interpolate.
 */
export const STRINGS = {
  pageTitle: 'Explore species',
  resultsTitle: 'All species',
  searchLabel: 'Search species',
  searchPlaceholder: 'Search by name, number or description…',
  searchHint: 'Try “lightning mouse-like creature”, “fire dog” or “gen 1 water”.',
  sortLabel: 'Sort',
  filtersTitle: 'Filters',
  filtersButton: (n: number) => (n ? `Filters (${n})` : 'Filters'),
  filtersLoading: 'Loading filters…',
  filtersUnavailable:
    'Looks (type, colour, shape, size, habitat) are not available right now; number and capture filters still work.',
  showResults: (n: number) => `Show ${n} species`,
  speciesCount: (n: number) => `${n} species`,
  understoodAs: 'Understood as:',
  activeFilters: 'Active filters',
  clearAll: 'Clear all',
  noMatchQuery: (q: string) => `No species match "${q}"`,
  noMatchFilters: 'No species match these filters',
  noMatchHint: 'Check the spelling, remove a filter, or search by number.',
  clearSearch: 'Clear search',
  showMore: (n: number) => `Show more (${n} left)`,
  facetLegend: {
    type: 'Type',
    color: 'Colour',
    shape: 'Shape',
    size: 'Size',
    gen: 'Generation',
    habitat: 'Habitat',
    captured: 'Captured'
  } as Record<FacetId, string>,
  looksLike: 'Looks like',
  askAi: (q: string) => `Ask AI about “${q}”`,
  askAiShort: 'Ask AI',
  meaningBadge: 'Meaning + word match'
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const SHAPES: Record<string, string> = {
  ball: 'Round',
  squiggle: 'Serpentine',
  fish: 'Fish-like',
  arms: 'Arms',
  blob: 'Blob',
  upright: 'Upright, tail',
  legs: 'Legs, no arms',
  quadruped: 'Four-legged',
  wings: 'Winged',
  tentacles: 'Tentacles',
  heads: 'Several heads',
  humanoid: 'Humanoid',
  'bug-wings': 'Insect wings',
  armor: 'Armoured'
};

const HABITATS: Record<string, string> = {
  cave: 'Caves',
  forest: 'Forest',
  grassland: 'Grassland',
  mountain: 'Mountains',
  rare: 'Rarely seen',
  'rough-terrain': 'Rough terrain',
  sea: 'Sea',
  urban: 'Towns and cities',
  'waters-edge': "Water's edge"
};

/** Size thresholds as people read them (see sizeBucket in @pokedex/core). */
const SIZES: Record<string, string> = {
  tiny: 'Tiny (under 0.4 m)',
  small: 'Small (0.4–0.8 m)',
  medium: 'Medium (0.8–1.5 m)',
  large: 'Large (1.5–2.5 m)',
  huge: 'Huge (2.5 m and up)'
};

const REGIONS = ['', 'Kanto', 'Johto', 'Hoenn', 'Sinnoh', 'Unova', 'Kalos', 'Alola', 'Galar', 'Paldea'];

/** The label of one facet value, e.g. ("gen", "1") -> "Gen 1 · Kanto". */
export const valueLabel = (facet: FacetId, value: string): string => {
  switch (facet) {
    case 'shape':
      return SHAPES[value] ?? capital(value);
    case 'habitat':
      return HABITATS[value] ?? capital(value.replace(/-/g, ' '));
    case 'size':
      return SIZES[value] ?? capital(value);
    case 'gen':
      return REGIONS[Number(value)] ? `Gen ${value} · ${REGIONS[Number(value)]}` : `Gen ${value}`;
    case 'captured':
      return value === 'yes' ? 'Captured' : 'Not captured';
    default:
      return capital(value);
  }
};

/** Short chip label, e.g. "Type: Electric", "Size: Tiny", "Looks like: mouse". */
export const chipLabel = (facet: FacetId | 'like', value: string): string => {
  if (facet === 'like') return `${STRINGS.looksLike}: ${value}`;
  const label = facet === 'size' ? capital(value) : valueLabel(facet, value);
  return `${STRINGS.facetLegend[facet]}: ${label}`;
};

export const interpretationLabel = (i: Pick<Interpretation, 'kind' | 'value'>) => chipLabel(i.kind, i.value);
