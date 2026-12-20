import { describe, expect, it } from 'vitest';
import { artworkSources, DEFAULT_SPRITE_BASE_URL } from './artwork';

describe('artworkSources', () => {
  it('tries the official artwork, then the sprite, for large pictures', () => {
    expect(artworkSources(25, DEFAULT_SPRITE_BASE_URL)).toEqual([
      `${DEFAULT_SPRITE_BASE_URL}/other/official-artwork/25.png`,
      `${DEFAULT_SPRITE_BASE_URL}/25.png`
    ]);
  });

  it('starts with the small sprite for list rows', () => {
    expect(artworkSources(7, 'http://127.0.0.1:5231/sprites/pokemon/', 'small')).toEqual([
      'http://127.0.0.1:5231/sprites/pokemon/7.png',
      'http://127.0.0.1:5231/sprites/pokemon/other/official-artwork/7.png'
    ]);
  });

  it('has nothing to try without a real id', () => {
    for (const id of [0, -1, 1.5, Number.NaN]) expect(artworkSources(id, DEFAULT_SPRITE_BASE_URL)).toEqual([]);
  });
});
