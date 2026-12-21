import { getIdFromURL } from './Common';

/** PokeAPI evolution-chain link, the parts the app reads. */
export interface ChainLink {
  species: { name: string; url: string } | null;
  evolution_details?: Array<EvolutionDetail>;
  evolves_to: ChainLink[];
}

/** PokeAPI evolution_details entry, the parts the app reads. */
export interface EvolutionDetail {
  trigger?: { name: string } | null;
  min_level?: number | null;
  item?: { name: string } | null;
  held_item?: { name: string } | null;
  min_happiness?: number | null;
  known_move?: { name: string } | null;
  time_of_day?: string | null;
  location?: { name: string } | null;
}

/** One species in the explorer. */
export interface EvolutionStage {
  name: string;
  id: number | undefined;
  /** 0 for the base species. */
  depth: number;
  /** Species it evolves from; undefined for the base species. */
  from: string | undefined;
  /** How it evolves from `from`, e.g. "Level 16"; empty when unknown or for the base species. */
  condition: string;
}

const words = (slug: string) => slug.replace(/-/g, ' ');

/** One evolution_details entry as a short phrase, e.g. "Level 16", "Use water stone". */
export const describeDetail = (detail: EvolutionDetail): string => {
  const parts: string[] = [];
  const trigger = detail.trigger?.name;
  if (trigger === 'use-item' && detail.item) parts.push(`Use ${words(detail.item.name)}`);
  else if (trigger === 'trade')
    parts.push(detail.held_item ? `Trade holding ${words(detail.held_item.name)}` : 'Trade');
  else if (typeof detail.min_level === 'number') parts.push(`Level ${detail.min_level}`);
  else if (trigger === 'level-up') parts.push('Level up');
  else if (trigger) parts.push(words(trigger).replace(/^./, (c) => c.toUpperCase()));
  if (typeof detail.min_happiness === 'number') parts.push('with high friendship');
  if (detail.known_move) parts.push(`knowing ${words(detail.known_move.name)}`);
  if (detail.time_of_day) parts.push(`at ${detail.time_of_day}`);
  if (detail.location) parts.push(`at ${words(detail.location.name)}`);
  return parts.join(' ');
};

/**
 * Flattens a chain (which may branch at any stage) into stages in
 * breadth-first order: every species once, with its parent and condition.
 * Alternative conditions for the same step are joined with "or".
 */
export const flattenChain = (root: ChainLink | null | undefined): EvolutionStage[] => {
  const stages: EvolutionStage[] = [];
  const seen = new Set<string>();
  const queue: Array<{ link: ChainLink; depth: number; from: string | undefined }> = root
    ? [{ link: root, depth: 0, from: undefined }]
    : [];
  while (queue.length) {
    const { link, depth, from } = queue.shift()!;
    if (!link.species || seen.has(link.species.name)) continue;
    seen.add(link.species.name);
    const conditions = Array.from(new Set((link.evolution_details ?? []).map(describeDetail).filter(Boolean)));
    stages.push({
      name: link.species.name,
      id: getIdFromURL(link.species.url),
      depth,
      from,
      condition: from ? conditions.join(' or ') : ''
    });
    link.evolves_to.forEach((next) => queue.push({ link: next, depth: depth + 1, from: link.species!.name }));
  }
  return stages;
};

/** Stages grouped by depth: [[base], [second stage...], ...]. */
export const byDepth = (stages: EvolutionStage[]): EvolutionStage[][] =>
  stages.reduce<EvolutionStage[][]>((rows, stage) => {
    (rows[stage.depth] ||= []).push(stage);
    return rows;
  }, []);

/** What `name` evolves from and into. */
export const neighbours = (
  stages: EvolutionStage[],
  name: string
): { from?: EvolutionStage; into: EvolutionStage[] } => {
  const self = stages.find((s) => s.name === name);
  return {
    from: self?.from ? stages.find((s) => s.name === self.from) : undefined,
    into: stages.filter((s) => s.from === name)
  };
};
