import { useEffect, useState } from 'react';
import type { VisualIndex } from '@pokedex/core';
import { VISUAL_INDEX_URL } from '../../config';

type State = { status: 'loading' } | { status: 'ready'; index: VisualIndex } | { status: 'error' };

let cached: Promise<VisualIndex> | undefined;

/** Fetches the index once per page load; a failed fetch can be retried by remounting. */
export const loadVisualIndex = (): Promise<VisualIndex> => {
  cached ??= fetch(VISUAL_INDEX_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`visual index: ${res.status}`);
      return res.json() as Promise<VisualIndex>;
    })
    .then((index) => {
      if (index.version !== 1 || !Array.isArray(index.entries)) throw new Error('visual index: unknown format');
      return index;
    })
    .catch((error) => {
      cached = undefined;
      throw error;
    });
  return cached;
};

/** Test hook: forget the cached index. */
export const resetVisualIndex = () => {
  cached = undefined;
};

const useVisualIndex = (): State => {
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    loadVisualIndex().then(
      (index) => live && setState({ status: 'ready', index }),
      () => live && setState({ status: 'error' })
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
};

export default useVisualIndex;
