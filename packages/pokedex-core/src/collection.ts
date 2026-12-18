import { getIdFromURL } from './url';

/**
 * Collection rules shared by every client (web and native): what an entry
 * is and how stored or synced data is cleaned. Storage lives in each app.
 */
export interface CollectionEntry {
  name: string;
  id?: number;
  /** ISO time of capture; empty for captures moved over from the previous version. */
  capturedAt: string;
}

/** Names as PokeAPI writes them. */
export const SPECIES_NAME = /^[a-z0-9-]{1,64}$/;

/** Keeps well-formed entries, first occurrence of each name, in order. */
export const normalise = (raw: unknown): CollectionEntry[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: CollectionEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { name, id, url, capturedAt } = item as Record<string, unknown>;
    if (typeof name !== 'string' || !SPECIES_NAME.test(name) || seen.has(name)) continue;
    seen.add(name);
    const numericId =
      typeof id === 'number' && Number.isInteger(id) && id > 0
        ? id
        : typeof url === 'string'
          ? getIdFromURL(url)
          : undefined;
    entries.push({
      name,
      ...(typeof numericId === 'number' && !Number.isNaN(numericId) ? { id: numericId } : {}),
      capturedAt: typeof capturedAt === 'string' ? capturedAt : ''
    });
  }
  return entries;
};
