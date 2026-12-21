import {
  exploreSearch,
  GENERATIONS,
  isDescriptive,
  type ExploreEntry,
  type FacetId,
  type FacetSelection,
  type Interpretation,
} from "@pokedex/core";
import { findLocal } from "./find";
import { titleCase } from "./titleCase";

/** The facets the Discover filter sheet offers, in order. */
export const DISCOVER_FACETS: FacetId[] = ["type", "gen", "color", "captured"];

export type DiscoverResult = {
  results: ExploreEntry[];
  /** What the query was read as ("fire dog": type fire, looks like dog). */
  interpreted: Interpretation[];
  counts: Record<FacetId, Record<string, number>>;
  values: Partial<Record<FacetId, string[]>>;
};

/**
 * Discover's search: a name ("pika", "grove", a name in the chosen
 * language) lists the species whose names match, as people expect from a
 * search field; a description ("fire dog", "gen 1 water", "#25") goes to
 * the shared explore engine, which reads facets and ranks by looks. The
 * ticked filters apply to both.
 */
export function discoverSearch(
  entries: ExploreEntry[],
  query: string,
  selected: FacetSelection,
  options: {
    nameOf?: (e: ExploreEntry) => string;
    isCaptured?: (name: string) => boolean;
  } = {},
): DiscoverResult {
  const explored = exploreSearch(entries, query, selected, {
    isCaptured: options.isCaptured,
  });
  const base = {
    interpreted: explored.interpretation.interpreted,
    counts: explored.counts,
    values: explored.values as Partial<Record<FacetId, string[]>>,
  };
  if (!query.trim() || isDescriptive(explored.interpretation))
    return { ...base, results: explored.results };
  const filtered = exploreSearch(entries, "", selected, {
    isCaptured: options.isCaptured,
  }).results;
  const byName = findLocal(filtered, query, options.nameOf);
  const read = explored.interpretation;
  // "electric", "gen 1", "#25": no name matches, but the engine read facets or a number.
  const readSomething =
    read.number !== undefined || read.interpreted.length > 0;
  if (byName.length === 0 && readSomething)
    return { ...base, results: explored.results };
  return { ...base, interpreted: [], results: byName };
}

/** A facet value as a person reads it: "Fire", "Gen 1 · Kanto", "Caught". */
export function facetLabel(facet: FacetId | "like", value: string): string {
  if (facet === "gen") {
    const g = GENERATIONS.find((x) => String(x.gen) === value);
    return g ? `Gen ${g.gen} · ${titleCase(g.region)}` : `Gen ${value}`;
  }
  if (facet === "captured") return value === "yes" ? "Caught" : "Not caught";
  if (facet === "like") return `Looks like ${value}`;
  return titleCase(value);
}

export const FACET_TITLES: Record<FacetId, string> = {
  type: "Type",
  gen: "Generation",
  color: "Colour",
  captured: "Collection",
  shape: "Shape",
  size: "Size",
  habitat: "Habitat",
};

/** Ticks or unticks one value; an emptied facet is dropped. */
export function toggleFacet(
  selected: FacetSelection,
  facet: FacetId,
  value: string,
): FacetSelection {
  const current = selected[facet] ?? [];
  const next = current.includes(value)
    ? current.filter((v) => v !== value)
    : [...current, value];
  const out = { ...selected };
  if (next.length) out[facet] = next;
  else delete out[facet];
  return out;
}

export const selectedCount = (selected: FacetSelection): number =>
  Object.values(selected).reduce((n, v) => n + (v?.length ?? 0), 0);
