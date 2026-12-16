import { useCallback, useEffect, useState } from 'react';
import type { CompareModule } from '../contracts/compare';
import { CompareLoadError, loadCompareModule } from '../Services/compareModule';

export type CompareModuleState =
  | { status: 'loading' }
  | { status: 'ready'; module: CompareModule }
  | { status: 'error'; error: CompareLoadError };

/** Pause before the one automatic retry of a failed load. */
export const AUTO_RETRY_DELAY_MS = 1000;

/** The loaded module, kept across visits to /compare; and whether the last attempt failed. */
let loaded: CompareModule | undefined;
let lastFailed = false;

/** Test helper: forget the loaded module. */
export const resetCompareModuleCache = () => {
  loaded = undefined;
  lastFailed = false;
};

const toLoadError = (error: unknown): CompareLoadError =>
  error instanceof CompareLoadError ? error : new CompareLoadError('unavailable', String(error));

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The Compare module for the page. A failed load is retried once on its own
 * after `retryDelayMs` (not when the module is incompatible: loading it
 * again would not help); after that the page offers `retry`. An attempt
 * after a failure asks the source for a fresh copy. Answers that arrive
 * after the page has gone are ignored.
 */
function useCompareModule(load = loadCompareModule, retryDelayMs = AUTO_RETRY_DELAY_MS) {
  const [state, setState] = useState<CompareModuleState>(() => (loaded ? { status: 'ready', module: loaded } : { status: 'loading' }));
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (loaded) {
      setState({ status: 'ready', module: loaded });
      return undefined;
    }
    let live = true;
    setState({ status: 'loading' });
    const attempt = () =>
      load({ fresh: lastFailed }).then(
        (module) => {
          lastFailed = false;
          return module;
        },
        (error: unknown) => {
          lastFailed = true;
          throw toLoadError(error);
        }
      );
    attempt()
      .catch(async (error: CompareLoadError) => {
        if (error.kind === 'incompatible' || !live) throw error;
        await wait(retryDelayMs);
        if (!live) throw error;
        return attempt();
      })
      .then(
        (module) => {
          if (!live) return;
          loaded = module;
          setState({ status: 'ready', module });
        },
        (error: unknown) => live && setState({ status: 'error', error: toLoadError(error) })
      );
    return () => {
      live = false;
    };
  }, [round, load, retryDelayMs]);

  const retry = useCallback(() => setRound((value) => value + 1), []);
  return { state, retry };
}

export default useCompareModule;
