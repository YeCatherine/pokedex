/**
 * The one port table for `pnpm stack` and `pnpm dev` / `pnpm start`.
 * Each port can be moved with STACK_<NAME>_PORT, e.g. STACK_DROPS_PORT=5333.
 * Both launchers read this table, so the services start where the dev panel
 * probes them.
 */
export const DEFAULT_PORTS = {
  fixtures: 5203,
  search: 5310,
  drops: 5222,
  api: 5204,
  web: 5201, // web app, Vite dev server (pnpm dev)
  prod: 5200, // web app, production build preview (pnpm start)
};

/** The ports for this environment: STACK_<NAME>_PORT wins over the default. */
export function stackPorts(env = process.env) {
  return Object.fromEntries(
    Object.entries(DEFAULT_PORTS).map(([name, fallback]) => [
      name,
      Number(env[`STACK_${name.toUpperCase()}_PORT`] || fallback),
    ]),
  );
}
