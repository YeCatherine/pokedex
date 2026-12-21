import { resolve } from 'path';
import { loadEnv, type Plugin } from 'vite';
import { applyLegacyEnv, LEGACY_PREFIX, PREFIX } from './src/legacyEnv';

/**
 * Accepts the old REACT_APP_* build settings for one release (see
 * src/legacyEnv.ts). Vite runs `config` hooks before it reads the
 * environment, so a REACT_APP_<NAME> copied to VITE_<NAME> here reaches
 * import.meta.env like any VITE_ setting, and the app reads only VITE_.
 */
export const legacyEnvNames = (): Plugin => ({
  name: 'pokedex-legacy-env-names',
  config(config, { mode }) {
    const root = resolve(config.root ?? process.cwd());
    const envDir = config.envDir ? resolve(root, config.envDir) : root;
    const used = applyLegacyEnv(process.env, loadEnv(mode, envDir, [PREFIX, LEGACY_PREFIX]));
    for (const name of used) {
      const next = PREFIX + name.slice(LEGACY_PREFIX.length);
      console.warn(`${name} is deprecated: set ${next} instead. The old name stops working in the next release.`);
    }
  }
});
