import type { VisualEntry, VisualHit } from '@pokedex/core';

export interface SemanticHit {
  entry: VisualEntry;
  /** Cosine similarity of normalised embeddings, -1..1. */
  similarity: number;
}

export interface MergedHit {
  entry: VisualEntry;
  score: number;
  fuzzy?: VisualHit;
  semantic?: SemanticHit;
}

/** Dot product; the vectors are already normalised, so this is the cosine. */
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** Nearest entries to the question's embedding. */
export const semanticSearch = (
  query: ArrayLike<number>,
  vectors: ArrayLike<number>[],
  entries: VisualEntry[],
  k = 12
): SemanticHit[] =>
  entries
    .map((entry, i) => ({ entry, similarity: dot(query, vectors[i]) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);

/**
 * Weight of the meaning ranking in the fusion. Measured on the real catalogue
 * (scripts/measure-browser-model.mjs): at equal weight the merged list did
 * worse than word matching alone, because the real index has no descriptive
 * text; at 0.5 meaning reorders and fills in without outvoting clear matches.
 */
export const SEMANTIC_WEIGHT = 0.5;

/** Weighted reciprocal rank fusion of the fuzzy and semantic lists (K = 60, as in the search service). */
export const mergeTiers = (
  fuzzy: VisualHit[],
  semantic: SemanticHit[],
  k = 12,
  K = 60,
  semanticWeight = SEMANTIC_WEIGHT
): MergedHit[] => {
  const merged = new Map<string, MergedHit>();
  fuzzy.forEach((hit, rank) => {
    merged.set(hit.entry.name, { entry: hit.entry, score: 1 / (K + rank + 1), fuzzy: hit });
  });
  semantic.forEach((hit, rank) => {
    const prev = merged.get(hit.entry.name);
    const score = semanticWeight / (K + rank + 1);
    if (prev) {
      prev.score += score;
      prev.semantic = hit;
    } else merged.set(hit.entry.name, { entry: hit.entry, score, semantic: hit });
  });
  return Array.from(merged.values())
    .sort((a, b) => b.score - a.score || a.entry.id - b.entry.id)
    .slice(0, k);
};
