import { normalise } from "../../packages/pokedex/src/Services/collection";
import type { CollectionEntry } from "../../packages/pokedex/src/Services/collection";
import {
  COMPARE_MAX,
  normaliseNames,
} from "../../packages/pokedex/src/contracts/compare";
import { bestIndexes } from "../../packages/pokedex/src/features/compare/compareModel";
import type { Detail } from "./api";

export { bestIndexes, COMPARE_MAX, normalise, normaliseNames };
export type { CollectionEntry };

/** What the app keeps on the device (one AsyncStorage value). */
export type Saved = {
  version: 1;
  collection: CollectionEntry[];
  compare: string[];
  catalog: { savedAt: string; entries: { id: number; name: string }[] } | null;
  details: Record<string, Detail>;
};

export const EMPTY: Saved = {
  version: 1,
  collection: [],
  compare: [],
  catalog: null,
  details: {},
};

/**
 * Reads a stored value. One this version cannot read (a newer format, or
 * damage) comes back empty and locked: the app must not write over it, so
 * rolling back and forward again loses nothing.
 */
export function readStoredValue(raw: string | null): {
  saved: Saved;
  locked: boolean;
} {
  if (raw === null || raw === "") return { saved: EMPTY, locked: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      (parsed as Partial<Saved>).version === 1
    ) {
      return { saved: readSaved(raw), locked: false };
    }
  } catch {
    // Unparseable: locked below.
  }
  return { saved: EMPTY, locked: true };
}

/** Reads a stored value with the web's rules; anything unreadable is empty. */
export function readSaved(raw: string | null): Saved {
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    if (!parsed || parsed.version !== 1) return EMPTY;
    return {
      version: 1,
      collection: normalise(parsed.collection),
      compare: normaliseNames(
        Array.isArray(parsed.compare) ? parsed.compare : []
      ).slice(0, COMPARE_MAX),
      catalog:
        parsed.catalog &&
        Array.isArray(parsed.catalog.entries) &&
        typeof parsed.catalog.savedAt === "string"
          ? parsed.catalog
          : null,
      details:
        parsed.details && typeof parsed.details === "object"
          ? parsed.details
          : {},
    };
  } catch {
    return EMPTY;
  }
}

export const isCaught = (s: Saved, name: string) =>
  s.collection.some((e) => e.name === name);

/** Catches or releases; catching twice keeps one entry. */
export function toggleCaught(
  s: Saved,
  p: { name: string; id?: number },
  now = new Date()
): Saved {
  return isCaught(s, p.name)
    ? { ...s, collection: s.collection.filter((e) => e.name !== p.name) }
    : {
        ...s,
        collection: normalise([
          ...s.collection,
          { name: p.name, id: p.id, capturedAt: now.toISOString() },
        ]),
      };
}

/** Adds to or removes from the comparison; a fourth is refused, not dropped silently. */
export function toggleCompare(
  s: Saved,
  name: string
): { saved: Saved; refused: boolean } {
  if (s.compare.includes(name))
    return {
      saved: { ...s, compare: s.compare.filter((n) => n !== name) },
      refused: false,
    };
  if (s.compare.length >= COMPARE_MAX) return { saved: s, refused: true };
  return { saved: { ...s, compare: [...s.compare, name] }, refused: false };
}

/** Rows of the comparison table: one per stat, with the highest marked. */
export function compareRows(details: Detail[]) {
  const names = [
    ...new Set(details.flatMap((d) => d.stats.map((s) => s.name))),
  ];
  return names.map((stat) => {
    const values = details.map(
      (d) => d.stats.find((s) => s.name === stat)?.baseStat
    );
    return { stat, values, best: bestIndexes(values) };
  });
}

/** Catalogue entries whose name contains the query (case and spaces ignored). */
export function search<T extends { name: string }>(
  entries: T[],
  query: string
): T[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, "-");
  return q ? entries.filter((e) => e.name.includes(q)) : entries;
}

/** Reduced motion: screens appear without sliding. */
export const stackAnimation = (reduceMotion: boolean) =>
  (reduceMotion ? "none" : "default") as "none" | "default";
