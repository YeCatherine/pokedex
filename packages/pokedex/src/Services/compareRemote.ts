import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
import * as Forma from '@forma/ui';
import { version as formaVersion } from '@forma/ui/package.json';
import { createInstance, ModuleFederation } from '@module-federation/runtime';

/**
 * The host side of Module Federation for the Compare remote, set up at
 * runtime (no build plugin in the host): one federation instance that
 * shares the host's React, ReactDOM and JSX runtime as singletons, so the
 * remote renders into the host's React tree with the host's context, and
 * the host's @forma/ui (the same vendored release, exact version), so the
 * remote ships no copy of the design system.
 *
 * Only loaded in builds made with REACT_APP_COMPARE_REMOTE_URL.
 */

export const REMOTE_NAME = 'pokedexCompare';

const reactShare = (lib: unknown) => ({
  version: React.version,
  lib: () => lib,
  shareConfig: { singleton: true, requiredVersion: `^${React.version}` }
});

const formaShare = {
  version: formaVersion,
  lib: () => Forma,
  shareConfig: { singleton: true, requiredVersion: formaVersion }
};

let federation: ModuleFederation | undefined;
let attempts = 0;

/**
 * The entry URL for an attempt. A browser keeps a failed ES module fetch
 * for the page's lifetime (the module map is keyed by URL), so a retry of
 * the same URL fails again without a request. A fresh attempt gets a URL of
 * its own.
 */
export const entryForAttempt = (entry: string, attempt: number): string => {
  if (attempt === 0) return entry;
  const url = new URL(entry, window.location.href);
  url.searchParams.set('attempt', String(attempt));
  return url.href;
};

/**
 * The remote's `./Compare` module. With `fresh`, the remote is registered
 * again (dropping the federation runtime's cached failed attempt) under a
 * new entry URL, so the remote entry is really fetched again.
 */
export const loadRemoteCompare = async (entry: string, fresh: boolean): Promise<unknown> => {
  if (fresh) attempts += 1;
  const remote = { name: REMOTE_NAME, entry: entryForAttempt(entry, attempts), type: 'module' as const };
  if (!federation) {
    federation = createInstance({
      name: 'pokedex',
      remotes: [remote],
      shared: {
        react: reactShare(React),
        'react-dom': reactShare(ReactDOM),
        'react/jsx-runtime': reactShare(jsxRuntime),
        '@forma/ui': formaShare
      }
    });
  } else if (fresh) {
    federation.registerRemotes([remote], { force: true });
  }
  const module = await federation.loadRemote(`${REMOTE_NAME}/Compare`);
  if (!module) throw new Error('the remote returned no module');
  return module;
};
