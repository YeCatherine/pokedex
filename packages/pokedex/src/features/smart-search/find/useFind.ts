import { useEffect, useMemo, useState } from 'react';
import { ASK, graphqlRequest } from '@pokedex/core';
import { DESKTOP, GRAPHQL_URL } from '../../../config';
import useVisualIndex from '../../describe/useVisualIndex';
import { createLocalFind, type FindGroups } from './localFind';

export interface ServerHit {
  id: number | null;
  name: string;
  why: string[];
}

export type ServerFind =
  { status: 'off' | 'idle' | 'loading' | 'error' } | { status: 'done'; q: string; hits: ServerHit[] };

/** Server search runs next to the local results only with the API (web builds). */
export const SERVER_FIND: boolean = !DESKTOP && Boolean(GRAPHQL_URL);

/** Instant results on this device; `ready` is false while the index loads. */
export const useLocalFind = (query: string): { groups: FindGroups; ready: boolean; failed: boolean } => {
  const index = useVisualIndex();
  const find = useMemo(() => (index.status === 'ready' ? createLocalFind(index.index.entries) : null), [index]);
  const groups = useMemo(() => (find ? find(query) : { species: [], looks: [] }), [find, query]);
  return { groups, ready: Boolean(find), failed: index.status === 'error' };
};

/**
 * The search service's hybrid ranking (keyword + meaning), asked once the
 * person stops typing for a moment; no written answer, so it stays fast.
 */
export const useServerFind = (query: string, delay = 300): ServerFind => {
  const [state, setState] = useState<ServerFind>({ status: SERVER_FIND ? 'idle' : 'off' });
  useEffect(() => {
    const q = query.trim();
    if (!SERVER_FIND) return undefined;
    if (q.length < 2) {
      setState({ status: 'idle' });
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState({ status: 'loading' });
      graphqlRequest(GRAPHQL_URL, ASK, { q, first: 5, filter: null, answer: false }, { signal: controller.signal })
        .then(({ data }) => {
          if (controller.signal.aborted) return;
          const hits = data?.search?.hits ?? [];
          setState({ status: 'done', q, hits: hits.map((h) => ({ id: h.id ?? null, name: h.name, why: h.why })) });
        })
        .catch(() => {
          if (!controller.signal.aborted) setState({ status: 'error' });
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, delay]);
  return state;
};
