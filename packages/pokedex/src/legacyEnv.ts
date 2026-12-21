/**
 * Build settings were named REACT_APP_* under Create React App. They are
 * VITE_* now (Vite's own prefix, the only one the build exposes to the app).
 *
 * For one release an old REACT_APP_<NAME> still works: when VITE_<NAME> is
 * not set, the Vite configs copy the old value over before Vite reads the
 * environment, and print a deprecation warning. When both are set, VITE_
 * wins. Remove this file and its two call sites in the release after.
 */
export const PREFIX = 'VITE_';
export const LEGACY_PREFIX = 'REACT_APP_';

type Env = Record<string, string | undefined>;

/** The VITE_* values to add for the REACT_APP_* settings that have no VITE_* counterpart. */
export const legacyFallbacks = (env: Env): Record<string, string> => {
  const fallbacks: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith(LEGACY_PREFIX) || value === undefined) continue;
    const name = PREFIX + key.slice(LEGACY_PREFIX.length);
    if (env[name] === undefined) fallbacks[name] = value;
  }
  return fallbacks;
};

/**
 * Applies the fallbacks to `target` (process.env in the Vite configs).
 * `fromFiles` is what the .env files hold; like Vite, the process
 * environment wins over them. Returns the old names that were used.
 */
export const applyLegacyEnv = (target: Env, fromFiles: Env = {}): string[] => {
  const fallbacks = legacyFallbacks({ ...fromFiles, ...target });
  Object.assign(target, fallbacks);
  return Object.keys(fallbacks).map((name) => LEGACY_PREFIX + name.slice(PREFIX.length));
};
