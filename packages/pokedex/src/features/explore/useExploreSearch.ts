import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  exploreSearch,
  isDescriptive,
  type ExploreEntry,
  type ExploreSearchResult,
  type FacetSelection,
  type VisualIndex
} from '@pokedex/core';
import IPokemonData from '../../Types/IPokemonData';
import useVisualIndex from '../describe/useVisualIndex';
import useSemanticModel, { INSTALLED_KEY } from '../describe/semantic/useSemanticModel';
import { semanticSearch, SEMANTIC_WEIGHT, type SemanticHit } from '../describe/semantic/rank';

/** Value that follows `value` after it has been still for `ms`. */
export const useSettled = <T>(value: T, ms: number): T => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
};

/**
 * Catalogue species joined with their visual index entries. Until the index
 * arrives (or if it cannot load) species have only id and name: the name,
 * number and generation searches still work.
 */
export const joinCatalogue = (pokemons: IPokemonData[], index: VisualIndex | undefined): ExploreEntry[] => {
  const byName = new Map(index?.entries.map((entry) => [entry.name, entry]));
  return pokemons.map((pokemon) => byName.get(pokemon.name) ?? { id: pokemon.id ?? 0, name: pokemon.name });
};

/**
 * Weighted reciprocal rank fusion of the word ranking and the meaning
 * ranking (K = 60 and the semantic weight as on Describe). Meaning can add
 * species the words missed, but only ones the facets allow.
 */
export const blendSemantic = (
  ranked: ExploreEntry[],
  semantic: SemanticHit[],
  allowed: Map<string, ExploreEntry>,
  K = 60
): ExploreEntry[] => {
  const score = new Map<string, { entry: ExploreEntry; score: number }>();
  ranked.forEach((entry, rank) => score.set(entry.name, { entry, score: 1 / (K + rank + 1) }));
  semantic.forEach((hit, rank) => {
    const entry = allowed.get(hit.entry.name);
    if (!entry) return;
    const add = SEMANTIC_WEIGHT / (K + rank + 1);
    const prev = score.get(entry.name);
    if (prev) prev.score += add;
    else score.set(entry.name, { entry, score: add });
  });
  return Array.from(score.values())
    .sort((a, b) => b.score - a.score || a.entry.id - b.entry.id)
    .map((s) => s.entry);
};

const modelInstalled = () => {
  try {
    return window.localStorage.getItem(INSTALLED_KEY) === 'installed';
  } catch {
    return false;
  }
};

/**
 * Meaning ranking from Describe's in-browser model, only when the person
 * installed it there: Explore never downloads it.
 */
const useInstalledMeaning = (index: VisualIndex | undefined, text: string) => {
  const [installed] = useState(modelInstalled);
  const model = useSemanticModel(installed ? index : undefined);
  const { embedQuery, vectors } = model;
  const ready = model.state.status === 'ready';
  const [hits, setHits] = useState<{ text: string; hits: SemanticHit[] }>();
  useEffect(() => {
    let live = true;
    if (!index || !ready || !text) return undefined;
    embedQuery(text).then((vector) => {
      if (live && vector && vectors.current)
        setHits({ text, hits: semanticSearch(vector, vectors.current, index.entries, 24) });
    });
    return () => {
      live = false;
    };
  }, [index, ready, text, embedQuery, vectors]);
  return ready && hits?.text === text ? hits.hits : undefined;
};

export interface ExploreSearch {
  indexStatus: 'loading' | 'ready' | 'error';
  /** @pokedex/core's exploreSearch: interpretation, applied facets, results, counts, values. */
  out: ExploreSearchResult;
  /** Final order before the page's sort: words, then meaning when the installed model has an answer. */
  entries: ExploreEntry[];
  descriptive: boolean;
  withMeaning: boolean;
}

/** Explore's search: the catalogue, its visual index and @pokedex/core's exploreSearch. */
const useExploreSearch = (
  pokemons: IPokemonData[],
  query: string,
  facets: FacetSelection,
  captured: ReadonlySet<string>
): ExploreSearch => {
  const state = useVisualIndex();
  const index = state.status === 'ready' ? state.index : undefined;
  // One entries array per catalogue and index, so exploreSearch prepares it once.
  const catalogue = useMemo(() => joinCatalogue(pokemons, index), [pokemons, index]);
  const isCaptured = useCallback((name: string) => captured.has(name), [captured]);
  const out = useMemo(
    () => exploreSearch(catalogue, query, facets, { isCaptured }),
    [catalogue, query, facets, isCaptured]
  );
  const descriptive = isDescriptive(out.interpretation);
  const settledText = useSettled(descriptive ? query.trim() : '', 300);
  const meaning = useInstalledMeaning(index, settledText);

  const entries = useMemo(() => {
    if (!meaning || !descriptive || !out.ranked) return out.results;
    // Species the applied facets allow, whatever the words say.
    const allowed = exploreSearch(catalogue, '', out.active, { isCaptured }).results;
    return blendSemantic(out.results, meaning, new Map(allowed.map((e) => [e.name, e])));
  }, [meaning, descriptive, out, catalogue, isCaptured]);

  return {
    indexStatus: state.status,
    out,
    entries,
    descriptive,
    withMeaning: Boolean(meaning && descriptive && out.ranked)
  };
};

export default useExploreSearch;
