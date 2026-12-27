/**
 * Runtime endpoints, overridable at build time through VITE_* settings so
 * tests and demos can run against local fixtures. Defaults are the public
 * PokeAPI endpoints the app has always used.
 */
const withTrailingSlash = (url: string): string => (url.endsWith('/') ? url : `${url}/`);
const withoutTrailingSlash = (url: string): string => url.replace(/\/+$/, '');

/** Base URL of the PokeAPI-compatible REST API. */
export const API_BASE_URL = withTrailingSlash(import.meta.env.VITE_POKEAPI_BASE_URL || 'https://pokeapi.co/api/v2/');

/** Base URL of the sprite repository (`<base>/<id>.png`, `<base>/other/official-artwork/<id>.png`). */
export const SPRITE_BASE_URL = withoutTrailingSlash(
  import.meta.env.VITE_SPRITE_BASE_URL || 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon'
);

/** Header logo. */
export const LOGO_URL = import.meta.env.VITE_LOGO_URL || `${import.meta.env.BASE_URL}logo.svg`;

/**
 * Optional seed for the "See also" suggestion. When set, the suggestion is
 * reproducible (tests, screenshots); when unset it stays random.
 */
export const RANDOM_SEED: number | undefined =
  import.meta.env.VITE_RANDOM_SEED && !Number.isNaN(Number(import.meta.env.VITE_RANDOM_SEED))
    ? Number(import.meta.env.VITE_RANDOM_SEED)
    : undefined;

/**
 * GraphQL endpoint of pokedex-api (e.g. http://127.0.0.1:3100/graphql). When
 * set, the catalog and detail pages load through it; otherwise through the
 * REST API above.
 */
export const GRAPHQL_URL: string = import.meta.env.VITE_GRAPHQL_URL || '';

/**
 * The static demo (VITE_STATIC_API=1, see scripts/build-pages-demo.mjs): REST
 * answers are JSON files in the build under the API base, one per request
 * (shared/data/staticApi.ts), so any static host can serve the app.
 */
export const STATIC_API: boolean = import.meta.env.VITE_STATIC_API === '1';

/** The guided tour and the "Static demo" note of the GitHub Pages demo (VITE_DEMO_TOUR=1). */
export const DEMO_TOUR: boolean = import.meta.env.VITE_DEMO_TOUR === '1';

/** What the Pages demo shows: "live" reads PokéAPI from the visitor's browser; otherwise the 30 fixture creatures. */
export const DEMO_DATA: 'live' | 'fixtures' = import.meta.env.VITE_DEMO_DATA === 'live' ? 'live' : 'fixtures';

/** Built for the desktop app (desktop/): Ask runs on the engine inside the app, no service worker. */
export const DESKTOP: boolean = import.meta.env.VITE_DESKTOP === '1';

/** Whether Describe it can ask the server for a written answer (web builds with the GraphQL API). */
export const DESCRIBE_ANSWER_AVAILABLE: boolean = !DESKTOP && Boolean(GRAPHQL_URL);

/** Drops nearby: web builds with the GraphQL API and VITE_DROPS=1 (the API needs DROPS_SERVICE_URL). */
export const DROPS_AVAILABLE: boolean = !DESKTOP && Boolean(GRAPHQL_URL) && import.meta.env.VITE_DROPS === '1';

/** Your data (bring your own catalogue): web builds with the API, which relays uploads to the search service. */
export const CATALOGUE_AVAILABLE: boolean = !DESKTOP && Boolean(GRAPHQL_URL);

/**
 * Ops (latency, fallbacks, errors, cost): web builds with the API, which serves GET /ops/summary.
 * VITE_OPS=0 builds it out (no nav entry, no route), e.g. when OPS_TOKEN closes the summary.
 */
export const OPS_AVAILABLE: boolean = !DESKTOP && Boolean(GRAPHQL_URL) && import.meta.env.VITE_OPS !== '0';

/**
 * Camera (photo search, card reader): web builds. Both download their model
 * from hosts that the desktop app's content security policy does not allow.
 */
export const CAMERA_AVAILABLE: boolean = !DESKTOP;

/** Whether Ask can answer: through the API on the web, built in on desktop. */
export const ASK_AVAILABLE: boolean = DESKTOP || Boolean(GRAPHQL_URL);

/**
 * Where the Compare feature comes from. Unset: the chunk built with the app.
 * Set to a Module Federation remote entry (e.g.
 * http://127.0.0.1:5205/remoteEntry.js): the separately deployed remote,
 * built with vite.remote.config.ts.
 */
export const COMPARE_REMOTE_URL: string = import.meta.env.VITE_COMPARE_REMOTE_URL || '';

/** How long one attempt to load the remote may take before it counts as failed. */
export const COMPARE_REMOTE_TIMEOUT_MS: number =
  Number(import.meta.env.VITE_COMPARE_REMOTE_TIMEOUT_MS) > 0
    ? Number(import.meta.env.VITE_COMPARE_REMOTE_TIMEOUT_MS)
    : 8000;

/**
 * Identifies the release in the footer (for example a commit hash set by
 * the deploy), so people and support can tell which version is running,
 * before and after an update. Empty: not shown.
 */
export const BUILD_ID: string = import.meta.env.VITE_BUILD_ID || '';

/** The "describe it" visual index (see scripts/build-visual-index.mjs); fixtures serve their own. */
export const VISUAL_INDEX_URL: string =
  import.meta.env.VITE_VISUAL_INDEX_URL || `${import.meta.env.BASE_URL}visual-index.json`;
