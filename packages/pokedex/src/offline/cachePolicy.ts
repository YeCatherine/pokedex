/**
 * What the service worker keeps for offline use, shared by the worker
 * (which caches as pages load) and the app (which saves a species ahead of
 * time when it is captured). Plain functions of URLs, no browser globals,
 * so both sides and the unit tests agree on every rule.
 *
 * - Data: GET requests under the REST API base. Network first with a time
 *   limit, so a reachable network always wins and a dead one falls back to
 *   the last good answer.
 * - Artwork (and the header logo): GET requests under the sprite base.
 *   Cache first: a sprite URL never changes content. Cross-origin <img>
 *   loads are opaque (status 0), so those are kept too; nothing else is.
 * - GraphQL is POST, which Cache Storage cannot key, so builds that read
 *   from GraphQL show the offline state instead of saved data.
 *
 * Cache names carry a version, so a release can change what is stored, or
 * how, without reading entries written by an older one: when a release
 * activates, the worker deletes this app's runtime caches of any other
 * version, and the app saves the collection again.
 */
export const RUNTIME_CACHE_VERSION = 1;
export const RUNTIME_CACHE_PREFIX = 'pokedex-';

export const API_CACHE = `${RUNTIME_CACHE_PREFIX}api-v${RUNTIME_CACHE_VERSION}`;
export const SPRITE_CACHE = `${RUNTIME_CACHE_PREFIX}sprites-v${RUNTIME_CACHE_VERSION}`;

/** Seconds to wait for the network before answering from the cache. */
export const API_NETWORK_TIMEOUT_SECONDS = 4;
export const API_MAX_ENTRIES = 400;
export const SPRITE_MAX_ENTRIES = 300;
export const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** Status codes worth keeping: real answers only, plus opaque cross-origin images. */
export const API_CACHEABLE_STATUSES = [200];
export const SPRITE_CACHEABLE_STATUSES = [0, 200];

const prefixOf = (base: string, origin: string): string => {
  const href = new URL(base, origin).href;
  return href.endsWith('/') ? href : `${href}/`;
};

/** True for the REST API's own resources (GET only). */
export const isApiRequest = (url: string, method: string, apiBase: string, origin: string): boolean =>
  method === 'GET' && url.startsWith(prefixOf(apiBase, origin));

/** True for creature artwork (GET only). */
export const isSpriteRequest = (url: string, method: string, spriteBase: string, origin: string): boolean =>
  method === 'GET' && url.startsWith(prefixOf(spriteBase, origin));

/** True for the header logo, an image like the artwork (cross-origin in production). */
export const isLogoRequest = (url: string, method: string, logoUrl: string, origin: string): boolean =>
  method === 'GET' && url === new URL(logoUrl, origin).href;

/** True for a runtime cache this app made under another version: deleted when a release activates. */
export const isOutdatedRuntimeCache = (name: string): boolean =>
  name.startsWith(RUNTIME_CACHE_PREFIX) && name !== API_CACHE && name !== SPRITE_CACHE;

/** Absolute URLs of what a species' card and detail page read, before the evolution chain is known. */
export const speciesUrls = (
  name: string,
  id: number | undefined,
  apiBase: string,
  spriteBase: string,
  origin: string
) => {
  const api = prefixOf(apiBase, origin);
  return {
    data: [`${api}pokemon/${name}`, `${api}pokemon-species/${name}`],
    artwork: typeof id === 'number' ? [artworkUrl(id, spriteBase, origin)] : []
  };
};

/** Absolute URL of an evolution chain resource. */
export const evolutionChainUrl = (chainId: number, apiBase: string, origin: string): string =>
  `${prefixOf(apiBase, origin)}evolution-chain/${chainId}`;

/** Absolute URL of a creature's official artwork (what cards and details show first). */
export const artworkUrl = (id: number, spriteBase: string, origin: string): string =>
  `${prefixOf(spriteBase, origin)}other/official-artwork/${id}.png`;
