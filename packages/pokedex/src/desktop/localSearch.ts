import type { AskQuery } from '@pokedex/core';

type AskAnswer = AskQuery['search'];

/** The search service's /search body (Python and Rust return the same shape). */
export interface ServiceAnswer {
  hits: Array<{ id?: number; name: string; why?: string[] }>;
  parsed: {
    names?: string[];
    types?: string[];
    move?: string | null;
    ability?: string | null;
    min_stats?: Record<string, number>;
    sort_by?: string | null;
    evolves_from?: string | null;
    evolves_into?: string | null;
    evolves_with_item?: boolean;
  };
  trace_id: string;
}

/** Same mapping pokedex-api applies to the service's answer, so the Ask page renders both alike. */
export function toAskAnswer(body: ServiceAnswer): AskAnswer {
  const p = body.parsed;
  return {
    hits: body.hits.map((h) => ({ id: h.id ?? null, name: h.name, why: h.why ?? [] })),
    filter: {
      names: p.names ?? [],
      types: p.types ?? [],
      move: p.move ?? null,
      ability: p.ability ?? null,
      minStats: Object.entries(p.min_stats ?? {}).map(([name, value]) => ({ name, value: Number(value) })),
      sortBy: p.sort_by ?? null,
      evolvesFrom: p.evolves_from ?? null,
      evolvesInto: p.evolves_into ?? null,
      evolvesWithItem: Boolean(p.evolves_with_item)
    },
    // The desktop engine (the Rust port) has no facets and writes no answers.
    facets: [],
    answer: null,
    answerStatus: 'not-asked',
    traceId: body.trace_id
  };
}

/**
 * Asks the search engine built into the desktop app (a Tauri command running
 * the Rust port in-process, with the catalogue in the binary): works offline.
 * The Tauri API is imported on first use, so web builds never load it.
 */
export async function askLocal(q: string, first: number): Promise<AskAnswer> {
  const { invoke } = await import('@tauri-apps/api/core');
  return toAskAnswer(await invoke<ServiceAnswer>('search', { q, k: first }));
}
