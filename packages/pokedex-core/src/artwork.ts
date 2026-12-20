/**
 * Where a creature's picture comes from, for every client. PokeAPI's sprite
 * repository (or the offline fixtures, which mirror its paths) has the large
 * official artwork and a small 96 px sprite; a client tries them in order
 * and shows its own placeholder when neither loads.
 */
export const DEFAULT_SPRITE_BASE_URL = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

export type ArtworkSize = 'large' | 'small';

/**
 * Image URLs to try, best first. `large` (detail pages, cards) starts with
 * the official artwork; `small` (list rows) starts with the 96 px sprite, so
 * a long list does not download 475 px images it shows at 48 px.
 */
export function artworkSources(id: number, spriteBase: string, size: ArtworkSize = 'large'): string[] {
  if (!Number.isInteger(id) || id <= 0) return [];
  const base = spriteBase.replace(/\/+$/, '');
  const artwork = `${base}/other/official-artwork/${id}.png`;
  const sprite = `${base}/${id}.png`;
  return size === 'small' ? [sprite, artwork] : [artwork, sprite];
}
