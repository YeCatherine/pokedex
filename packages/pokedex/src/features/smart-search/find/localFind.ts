import { createVisualSearch, exploreSearch, type Interpretation, type VisualEntry } from '@pokedex/core';
import { why } from '../../describe/why';

export interface LooksHit {
  entry: VisualEntry;
  why: string[];
}

export interface FindGroups {
  /** Species whose name or national number matches what was typed. */
  species: VisualEntry[];
  /** Species that look like what was typed (colour, shape, type, habitat…), with the reason. */
  looks: LooksHit[];
}

const EMPTY: FindGroups = { species: [], looks: [] };

const KIND: Record<Interpretation['kind'], string> = {
  type: 'type',
  color: 'colour',
  shape: 'shape',
  size: 'size',
  gen: 'generation',
  habitat: 'habitat',
  captured: 'captured',
  like: 'looks like'
};

const reason = (i: Interpretation) => (i.kind === 'like' ? `looks like ${i.value}` : `${i.value} (${KIND[i.kind]})`);

/**
 * Instant results on this device, as the person types: species by name or
 * number, then by looks. The looks group runs on exploreSearch from
 * @pokedex/core (everyday words read as type, colour, shape, size,
 * generation and habitat facets, the rest ranked), the engine the Explore
 * page uses, prepared once per index. No network.
 */
export const createLocalFind = (entries: VisualEntry[]) => {
  const visual = createVisualSearch(entries);
  const byName = new Map(entries.map((e) => [e.name, e]));
  return (query: string, limit = 5): FindGroups => {
    const q = query.trim().toLowerCase();
    if (!q) return EMPTY;
    const search = exploreSearch(entries, q);
    const parsed = search.interpretation;
    if (parsed.number !== undefined)
      return { species: entries.filter((e) => e.id === parsed.number).slice(0, limit), looks: [] };

    const prefix = entries.filter((e) => e.name.startsWith(q));
    const inside = entries.filter((e) => !e.name.startsWith(q) && e.name.includes(q));
    const species = [...prefix, ...inside].slice(0, limit);

    // Only a description gets a looks group: facets read from it, or words that are not a name.
    const describing = parsed.interpreted.length > 0 || parsed.words.some((w) => !parsed.nameWords.includes(w));
    if (!describing) return { species, looks: [] };

    const named = new Set(species.map((e) => e.name));
    const facets = parsed.interpreted.map(reason);
    // Per-species reasons for the free words, from the fuzzy visual matcher.
    const fuzzy = new Map(visual(q, 50).map((hit) => [hit.entry.name, why(hit)]));
    const looks = search.results
      .filter((e) => !named.has(e.name))
      .slice(0, limit)
      .map((e) => {
        const entry = byName.get(e.name) as VisualEntry;
        const words = (fuzzy.get(e.name) ?? []).filter((w) => !facets.some((f) => w.startsWith(f.split(' (')[0])));
        return { entry, why: [...facets, ...words] };
      });
    return { species, looks };
  };
};
