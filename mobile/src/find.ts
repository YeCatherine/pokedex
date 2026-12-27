/**
 * Find: names on the device ranked as a person expects (exact, starts
 * with, a word starts with, contains), then the device search's matches
 * (nativeSearch.ts), merged with the server's, which can find by type or
 * stat as well as by name.
 */

type Entry = { id: number; name: string };
const slug = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "-");

function rank(candidates: string[], q: string): number {
  let best = 4;
  for (const c of candidates) {
    if (c === q) return 0;
    if (c.startsWith(q)) best = Math.min(best, 1);
    else if (c.split("-").some((w) => w.startsWith(q))) best = Math.min(best, 2);
    else if (c.includes(q)) best = Math.min(best, 3);
  }
  return best;
}

export function findLocal<T extends Entry>(
  entries: T[],
  query: string,
  nameOf?: (entry: T) => string,
): T[] {
  const q = slug(query);
  if (!q) return entries;
  return entries
    .map((entry, index) => {
      const names = [entry.name];
      if (nameOf) names.push(slug(nameOf(entry)));
      return { entry, index, score: rank(names, q) };
    })
    .filter((r) => r.score < 4)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((r) => r.entry);
}

export type FindHit = {
  id: number | null;
  name: string;
  why: string[];
  source: "device" | "server";
};

export function mergeFind(
  local: (Entry & { why?: string[] })[],
  server: { id?: number | null; name: string; why: string[] }[],
  limit = 50,
): FindHit[] {
  const seen = new Set<string>();
  const out: FindHit[] = [];
  for (const e of local) {
    if (seen.has(e.name)) continue;
    seen.add(e.name);
    out.push({ id: e.id, name: e.name, why: e.why ?? [], source: "device" });
  }
  for (const h of server) {
    if (seen.has(h.name)) continue;
    seen.add(h.name);
    out.push({ id: h.id ?? null, name: h.name, why: h.why, source: "server" });
  }
  return out.slice(0, limit);
}
