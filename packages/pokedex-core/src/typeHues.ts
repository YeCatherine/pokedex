/**
 * Accent hue per creature type (PokeAPI types and the fixture catalogue's).
 * A hue only colours a type's dot, border or tint; labels keep the theme's
 * text colour, so contrast never depends on the type. Shared by the web app
 * and the Expo app.
 */
export const TYPE_HUES: Readonly<Record<string, string>> = {
  normal: '#A8A29E',
  fire: '#FB923C',
  ember: '#FB923C',
  water: '#38BDF8',
  grass: '#84CC16',
  forest: '#84CC16',
  electric: '#FACC15',
  spark: '#FACC15',
  ice: '#67E8F9',
  crystal: '#C084FC',
  fighting: '#F87171',
  poison: '#C084FC',
  ground: '#D6A35C',
  earth: '#D6A35C',
  flying: '#93C5FD',
  air: '#93C5FD',
  cloud: '#BAE6FD',
  psychic: '#F472B6',
  bug: '#A3E635',
  rock: '#C8A26B',
  ghost: '#A78BFA',
  shade: '#A78BFA',
  dragon: '#818CF8',
  dark: '#78716C',
  steel: '#94A3B8',
  fairy: '#F9A8D4'
};

/** The hue of a type, or undefined for a type the palette lacks. */
export const typeHueOf = (type: string): string | undefined => TYPE_HUES[type];
