import { mergeTiers, semanticSearch } from './rank';
import type { VisualEntry, VisualHit } from '@pokedex/core';

const entry = (id: number, name: string) => ({ id, name }) as VisualEntry;
const a = entry(1, 'a');
const b = entry(2, 'b');
const c = entry(3, 'c');

describe('semantic ranking', () => {
  test('orders by cosine of normalised vectors', () => {
    const hits = semanticSearch(
      [1, 0],
      [
        [0, 1],
        [1, 0],
        [0.6, 0.8]
      ],
      [a, b, c]
    );
    expect(hits.map((h) => h.entry.name)).toEqual(['b', 'c', 'a']);
    expect(hits[0].similarity).toBeCloseTo(1);
  });

  test('fuses fuzzy and semantic lists by reciprocal rank, keeping both reasons', () => {
    const fuzzy = [
      { entry: a, score: 9, matched: [] },
      { entry: b, score: 5, matched: [] }
    ] as VisualHit[];
    const semantic = [
      { entry: b, similarity: 0.9 },
      { entry: c, similarity: 0.8 }
    ];
    const merged = mergeTiers(fuzzy, semantic);
    // b is second by words and first by meaning: it wins the fusion.
    expect(merged.map((m) => m.entry.name)).toEqual(['b', 'a', 'c']);
    expect(merged[0].fuzzy && merged[0].semantic).toBeTruthy();
    expect(merged[2].fuzzy).toBeUndefined();
  });
});
