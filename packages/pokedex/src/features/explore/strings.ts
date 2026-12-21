import { useMemo } from 'react';
import type { FacetId, Interpretation } from '@pokedex/core';
import { EN, MessageKey, useI18n, type Wording } from '../../i18n';

/**
 * Explore's search in words, from the i18n dictionaries (explore.*, facet.*,
 * shape.*, habitat.*, size.*, color.*, type.*, region.*). useExploreStrings()
 * gives them in the chosen language; STRINGS and the plain helpers below are
 * the English ones, for code without a provider.
 */

/** The example queries stay English: the query parser reads English. */
export const SEARCH_EXAMPLES = ['lightning mouse-like creature', 'fire dog', 'gen 1 water'] as const;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const FACETS: readonly FacetId[] = ['type', 'color', 'shape', 'size', 'gen', 'habitat', 'captured'];

export const exploreStrings = (w: Wording) => {
  const { t, plural } = w;
  /** A key when the dictionary has one, else the value as people would write it. */
  const known = (key: string, fallback: string) => {
    const text = t(key as MessageKey);
    return text === undefined || text === key ? fallback : text;
  };
  const facetLegend = Object.fromEntries(FACETS.map((f) => [f, t(`facet.${f}` as MessageKey)])) as Record<
    FacetId,
    string
  >;

  /** The label of one facet value, e.g. ("gen", "1") -> "Gen 1 · Kanto". */
  const valueLabel = (facet: FacetId, value: string): string => {
    switch (facet) {
      case 'shape':
      case 'habitat':
      case 'color':
      case 'type':
      case 'size':
        return known(`${facet}.${value}`, capital(facet === 'habitat' ? value.replace(/-/g, ' ') : value));
      case 'gen': {
        const region = known(`region.${Number(value)}`, '');
        return region ? t('facet.gen.region', { n: value, region }) : t('facet.gen.value', { n: value });
      }
      case 'captured':
        return t(value === 'yes' ? 'facet.captured.yes' : 'facet.captured.no');
      default:
        return capital(value);
    }
  };

  /** Short chip label, e.g. "Type: Electric", "Size: Tiny", "Looks like: mouse". */
  const chipLabel = (facet: FacetId | 'like', value: string): string => {
    if (facet === 'like') return t('explore.chip', { facet: t('explore.looksLike'), value });
    const label = facet === 'size' ? known(`size.short.${value}`, capital(value)) : valueLabel(facet, value);
    return t('explore.chip', { facet: facetLegend[facet], value: label });
  };

  return {
    pageTitle: t('explore.pageTitle'),
    resultsTitle: t('explore.resultsTitle'),
    searchLabel: t('explore.searchLabel'),
    searchPlaceholder: t('explore.searchPlaceholder'),
    /** The hint as one string; render searchHintTemplate with rich() to mark the examples lang="en". */
    searchHint: t('explore.searchHint', { a: SEARCH_EXAMPLES[0], b: SEARCH_EXAMPLES[1], c: SEARCH_EXAMPLES[2] }),
    searchHintTemplate: t('explore.searchHint'),
    sortLabel: t('explore.sortLabel'),
    filtersTitle: t('explore.filtersTitle'),
    filtersButton: (n: number) => (n ? t('explore.filtersCount', { count: n }) : t('explore.filtersTitle')),
    filtersLoading: t('explore.filtersLoading'),
    filtersUnavailable: t('explore.filtersUnavailable'),
    showResults: (n: number) => plural('explore.showResults', n),
    speciesCount: (n: number) => plural('explore.speciesCount', n),
    understoodAs: t('explore.understoodAs'),
    activeFilters: t('explore.activeFilters'),
    clearAll: t('explore.clearAll'),
    noMatchQuery: (q: string) => t('explore.noMatchQuery', { q }),
    noMatchFilters: t('explore.noMatchFilters'),
    noMatchHint: t('explore.noMatchHint'),
    clearSearch: t('explore.clearSearch'),
    showMore: (n: number) => t('explore.showMore', { count: n }),
    facetLegend,
    looksLike: t('explore.looksLike'),
    askAi: (q: string) => t('explore.askAi', { q }),
    askAiShort: t('explore.askAiShort'),
    meaningBadge: t('explore.meaningBadge'),
    valueLabel,
    chipLabel,
    interpretationLabel: (i: Pick<Interpretation, 'kind' | 'value'>) => chipLabel(i.kind, i.value)
  };
};

export type ExploreStrings = ReturnType<typeof exploreStrings>;

/** Explore's words in the chosen language. */
export const useExploreStrings = (): ExploreStrings => {
  const i18n = useI18n();
  return useMemo(() => exploreStrings(i18n), [i18n]);
};

/** English, for code without a provider. */
export const STRINGS: ExploreStrings = exploreStrings(EN);
export const { valueLabel, chipLabel, interpretationLabel } = STRINGS;
