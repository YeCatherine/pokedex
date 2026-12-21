import { describe, expect, it } from 'vitest';
import { TYPE_HUES, typeHueOf } from './typeHues';

describe('type hues', () => {
  it('covers all 18 PokeAPI types with a hex colour', () => {
    const pokeapi = [
      'normal',
      'fire',
      'water',
      'grass',
      'electric',
      'ice',
      'fighting',
      'poison',
      'ground',
      'flying',
      'psychic',
      'bug',
      'rock',
      'ghost',
      'dragon',
      'dark',
      'steel',
      'fairy'
    ];
    for (const t of pokeapi) expect(typeHueOf(t)).toMatch(/^#[0-9A-F]{6}$/);
  });
  it('gives fixture types the hue of the type they stand for', () => {
    expect(TYPE_HUES.ember).toBe(TYPE_HUES.fire);
    expect(TYPE_HUES.spark).toBe(TYPE_HUES.electric);
    expect(TYPE_HUES.forest).toBe(TYPE_HUES.grass);
  });
  it('returns undefined for an unknown type, so callers pick their fallback', () => {
    expect(typeHueOf('stellar')).toBeUndefined();
  });
});
