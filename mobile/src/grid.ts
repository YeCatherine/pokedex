/** Columns for the Discover grid: two on a phone, more as the window widens. */
export function gridColumns(width: number): number {
  if (width >= 1024) return 5;
  if (width >= 768) return 4;
  if (width >= 560) return 3;
  return 2;
}

/** "#025": the Pokédex number as the list and the detail page print it. */
export function dexNumber(id: number): string {
  return `#${String(id).padStart(3, "0")}`;
}

/** "025": the big number printed behind the artwork, without the "#". */
export function ghostNumber(id: number): string {
  return String(id).padStart(3, "0");
}

/**
 * The two stops of a card or hero background, from a type's hue: strong at
 * the top-left, almost gone at the bottom-right. Dark mode uses less of the
 * hue so the artwork, not the tint, stays the brightest thing on screen.
 * Falls back to the theme's subtle colour when the type is unknown.
 */
export function heroGradient(
  hue: string | undefined,
  dark: boolean,
  fallback: string,
): [string, string] {
  if (!hue) return [fallback, fallback];
  return dark ? [`${hue}40`, `${hue}0D`] : [`${hue}47`, `${hue}14`];
}
