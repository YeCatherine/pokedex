import { useEffect, useState } from 'react';
import PokemonListService from '../../shared/data/PokemonListService';
import { getIdFromURL } from '../../shared/data/Common';
import { EvolutionStage, flattenChain } from '../../shared/data/evolution';

export type EvolutionState =
  { status: 'none' } | { status: 'loading' } | { status: 'error' } | { status: 'ready'; stages: EvolutionStage[] };

/**
 * Loads the species' evolution chain. A newer species cancels the request
 * for the previous one, so a late answer never shows another creature's chain.
 */
export function useEvolutionChain(chainUrl: string | undefined): EvolutionState & { retry: () => void } {
  const [state, setState] = useState<EvolutionState>({ status: 'none' });
  const [attempt, setAttempt] = useState(0);
  const chainId = chainUrl ? getIdFromURL(chainUrl) : undefined;

  useEffect(() => {
    if (typeof chainId !== 'number' || Number.isNaN(chainId)) {
      setState({ status: 'none' });
      return undefined;
    }
    const controller = new AbortController();
    setState({ status: 'loading' });
    PokemonListService.getEvolutionChain(chainId, { signal: controller.signal })
      .then((response: { data?: { chain?: unknown } }) => {
        if (!controller.signal.aborted)
          setState({ status: 'ready', stages: flattenChain(response.data?.chain as never) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' });
      });
    return () => controller.abort();
  }, [chainId, attempt]);

  return { ...state, retry: () => setAttempt((n) => n + 1) };
}
