import { CompareModule, isCompatibleVersion } from '../contracts/compare';
import { COMPARE_REMOTE_TIMEOUT_MS } from '../config';

/**
 * Loads the Compare feature for the host: from the chunk built with the app,
 * or from the separately deployed remote when REACT_APP_COMPARE_REMOTE_URL is
 * set at build time. Either way the caller gets a module that implements a
 * compatible contract version, or a CompareLoadError saying why not.
 */

export type CompareLoadErrorKind = 'unavailable' | 'timeout' | 'incompatible';

export class CompareLoadError extends Error {
  constructor(
    readonly kind: CompareLoadErrorKind,
    message: string
  ) {
    super(message);
    this.name = 'CompareLoadError';
  }
}

/** Where a module comes from; `fresh` asks to fetch it again after a failure instead of reusing a cached attempt. */
export type CompareSource = (options: { fresh: boolean }) => Promise<unknown>;

/** The module, if it implements a version of the contract this host can mount. */
export const checkCompareModule = (value: unknown): CompareModule => {
  const module = value as Partial<CompareModule> | null;
  const version = module?.COMPARE_CONTRACT_VERSION;
  if (!isCompatibleVersion(version)) {
    throw new CompareLoadError(
      'incompatible',
      `Compare implements contract ${String(version)}, this app needs a compatible version`
    );
  }
  if (typeof module?.default !== 'function' && typeof module?.default !== 'object') {
    throw new CompareLoadError('incompatible', 'Compare module has no component');
  }
  return module as CompareModule;
};

/**
 * A loader that gives up on an attempt after `timeoutMs`, reports any
 * failure as a CompareLoadError and checks the contract version.
 */
export const createCompareLoader =
  (source: CompareSource, timeoutMs: number) =>
  (options: { fresh: boolean }): Promise<CompareModule> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new CompareLoadError('timeout', `Compare did not load within ${timeoutMs} ms`)),
        timeoutMs
      );
    });
    const load = source(options).catch((error: unknown) => {
      throw new CompareLoadError(
        'unavailable',
        `Compare could not be loaded: ${error instanceof Error ? error.message : String(error)}`
      );
    });
    return Promise.race([load, timeout])
      .finally(() => clearTimeout(timer))
      .then(checkCompareModule);
  };

/*
 * The source is chosen at build time: Vite replaces import.meta.env.* with
 * literals, so a build includes only the branch it uses (no federation
 * runtime in the local build, no local Compare chunk in the remote one).
 */
const fromBuild: CompareSource = import.meta.env.REACT_APP_COMPARE_REMOTE_URL
  ? ({ fresh }) =>
      import('./compareRemote').then((remote) =>
        remote.loadRemoteCompare(import.meta.env.REACT_APP_COMPARE_REMOTE_URL as string, fresh)
      )
  : () => import('../features/compare');

/**
 * Attempts whose request has not settled yet, including ones the loader
 * already gave up on after its timeout. A browser shares a module request
 * between imports of the same URL, so a new attempt made while an old one
 * still hangs waits on the same request (see useCompareModule).
 */
let unsettled = 0;
const source: CompareSource = (options) => {
  unsettled += 1;
  return fromBuild(options).finally(() => {
    unsettled -= 1;
  });
};

/** Whether an earlier attempt is still waiting for its answer. */
export const earlierAttemptPending = (): boolean => unsettled > 0;

export const loadCompareModule = createCompareLoader(source, COMPARE_REMOTE_TIMEOUT_MS);
