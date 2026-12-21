import type { AskQuery, SearchFilterInput } from './gql/graphql';

/** One search result set from `ASK`. */
export type AskResult = NonNullable<AskQuery['search']>;
/** How the service understood the question. */
export type AskFilter = AskResult['filter'];
export type AskAnswer = NonNullable<AskResult['answer']>;

/**
 * Questions that show what the search understands; shared by web and mobile.
 * None names a species, so each works on the fixture catalogue and on the
 * real one (pnpm dev) alike.
 */
export const ASK_EXAMPLES = [
  'fastest water creature',
  'fast water creatures',
  'strong fire creatures',
  'creatures that evolve with an item',
  'a move that strikes from the shadows'
] as const;

export const STATS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'] as const;

/**
 * The person's edits to the understood filter. A field that is set replaces
 * what the question said (an empty list clears it); an absent one keeps it.
 */
export interface Refine {
  types?: string[];
  minStats?: Array<{ name: string; value: number }>;
  sortBy?: string | null;
  evolvesWithItem?: boolean;
}

export const isRefined = (refine: Refine): boolean => Object.keys(refine).length > 0;

/** Later edits win field by field. */
export const mergeRefine = (base: Refine, change: Refine): Refine => ({
  ...base,
  ...change
});

/** The GraphQL `filter` argument: only the edited fields; the rest left to the question. */
export function toFilterInput(refine: Refine): SearchFilterInput | null {
  if (!isRefined(refine)) return null;
  return {
    names: undefined,
    move: undefined,
    ability: undefined,
    evolvesFrom: undefined,
    evolvesInto: undefined,
    types: refine.types,
    minStats: refine.minStats,
    sortBy: refine.sortBy,
    evolvesWithItem: refine.evolvesWithItem
  };
}

export interface FilterChip {
  label: string;
  /** The edit that removes this part, when the person can edit it. */
  remove?: Refine;
}

/** The understood filter as chips; each editable part knows how to remove itself. */
export function filterChips(f: AskFilter): FilterChip[] {
  const out: FilterChip[] = [];
  if (f.types.length) out.push({ label: `type: ${f.types.join(' and ')}`, remove: { types: [] } });
  for (const s of f.minStats)
    out.push({
      label: `${s.name} at least ${s.value}`,
      remove: { minStats: f.minStats.filter((other) => other.name !== s.name) }
    });
  if (f.sortBy) out.push({ label: `highest ${f.sortBy} first`, remove: { sortBy: null } });
  if (f.move) out.push({ label: `knows ${f.move}` });
  if (f.ability) out.push({ label: `ability ${f.ability}` });
  if (f.evolvesFrom) out.push({ label: `evolves from ${f.evolvesFrom}` });
  if (f.evolvesInto) out.push({ label: `evolves into ${f.evolvesInto}` });
  if (f.evolvesWithItem) out.push({ label: 'evolves with an item', remove: { evolvesWithItem: false } });
  if (f.names.length) out.push({ label: `named ${f.names.join(', ')}` });
  return out;
}

/** "How the question was understood", in plain words. */
export const describeFilter = (f: AskFilter): string[] => filterChips(f).map((chip) => chip.label);

/** Who wrote the answer, so a reader knows how far to trust it. */
export function answerProvenance(answer: AskAnswer, status: string): string {
  if (answer.source === 'model')
    return `Written by a local model (${answer.model ?? 'unknown'}) and checked against the catalogue.`;
  return status === 'ok'
    ? 'Built from the catalogue facts of the matches.'
    : 'Built from the catalogue facts: the local model’s answer did not pass the check.';
}

/** One sentence for a screen reader when results arrive. */
export function askAnnouncement(result: AskResult): string {
  const n = result.hits.length;
  const matches = n === 0 ? 'No matches' : n === 1 ? '1 match' : `${n} matches`;
  return result.answer ? `${matches}. Answer: ${result.answer.text}` : `${matches}.`;
}
