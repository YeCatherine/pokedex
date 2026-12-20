import type { ExploreEntry, VisualEntry } from '@pokedex/core';
import { blendSemantic, joinCatalogue } from './useExploreSearch';

const v = (id: number, name: string): VisualEntry => ({
  id,
  name,
  color: 'blue',
  shape: 'fish',
  habitat: null,
  genus: 'Fish',
  text: '',
  height: 5,
  weight: 1
});

describe('joinCatalogue', () => {
  test('uses the index entry where there is one, id and name otherwise', () => {
    const joined = joinCatalogue([{ id: 1, name: 'a' } as never, { id: 2, name: 'b' } as never], {
      version: 1,
      source: 't',
      entries: [v(1, 'a')]
    });
    expect(joined).toEqual([v(1, 'a'), { id: 2, name: 'b' }]);
    expect(joinCatalogue([{ id: null, name: 'c' } as never], undefined)).toEqual([{ id: 0, name: 'c' }]);
  });
});

describe('blendSemantic', () => {
  const a = v(1, 'a');
  const b = v(2, 'b');
  const c = v(3, 'c');
  const allowed = new Map<string, ExploreEntry>([a, b].map((e) => [e.name, e]));

  test('meaning reorders the word ranking and adds only species the facets allow', () => {
    // Words: a, b. Meaning: c (not allowed), b, a.
    const blended = blendSemantic(
      [a, b],
      [
        { entry: c, similarity: 0.9 },
        { entry: b, similarity: 0.8 },
        { entry: a, similarity: 0.1 }
      ],
      allowed
    );
    expect(blended.map((e) => e.name)).toEqual(['a', 'b']);
    // An allowed species only meaning found joins at the end.
    const more = blendSemantic([a], [{ entry: b, similarity: 0.9 }], allowed);
    expect(more.map((e) => e.name)).toEqual(['a', 'b']);
  });

  test('a strong meaning match can move up past a weak word match', () => {
    const words = Array.from({ length: 5 }, (_, i) => v(10 + i, `w${i}`));
    const ok = new Map<string, ExploreEntry>(words.map((e) => [e.name, e]));
    const blended = blendSemantic(words, [{ entry: words[4], similarity: 0.9 }], ok);
    expect(blended.map((e) => e.name).indexOf('w4')).toBeLessThan(4);
  });
});
