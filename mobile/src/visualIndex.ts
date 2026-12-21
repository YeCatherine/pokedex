import type { ExploreEntry } from "@pokedex/core";

/**
 * The visual index: types, colour, shape, size and habitat per species,
 * which Discover's filters and type chips read. The live catalogue's index
 * is bundled (assets/visual-index.json, a copy of the web's
 * public/visual-index.json, parsed on first use); another catalogue, such as
 * the offline fixtures, names its own with EXPO_PUBLIC_POKEDEX_VISUAL_INDEX_URL.
 */
export const VISUAL_INDEX_URL =
  process.env.EXPO_PUBLIC_POKEDEX_VISUAL_INDEX_URL?.trim() || null;

type IndexFile = { entries: ExploreEntry[] };

let bundled: ExploreEntry[] | null = null;

export async function loadVisualIndex(
  fetchImpl: typeof fetch = fetch,
  url: string | null = VISUAL_INDEX_URL,
): Promise<ExploreEntry[]> {
  if (url) {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Visual index: HTTP ${res.status}`);
    return ((await res.json()) as IndexFile).entries;
  }
  // Lazy, like the names data: 160 kB parsed only when Discover first needs it.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  bundled ??= (require("../assets/visual-index.json") as IndexFile).entries;
  return bundled;
}

/**
 * The catalogue with each species' index fields, joined by name: a species
 * the index lacks (or an index of another catalogue) adds nothing, so a
 * card never shows another creature's types.
 */
export function joinIndex(
  catalog: { id: number; name: string }[],
  index: ExploreEntry[],
): ExploreEntry[] {
  const byName = new Map(index.map((e) => [e.name, e]));
  return catalog.map((c) => {
    const e = byName.get(c.name);
    return e ? { ...e, id: c.id, name: c.name } : { id: c.id, name: c.name };
  });
}
