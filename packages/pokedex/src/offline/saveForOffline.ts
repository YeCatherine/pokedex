import { API_BASE_URL, GRAPHQL_URL, SPRITE_BASE_URL } from '../config';
import { getIdFromURL } from '../Services/Common';
import { ChainLink, flattenChain } from '../Services/evolution';
import { API_CACHE, artworkUrl, evolutionChainUrl, SPRITE_CACHE, speciesUrls } from './cachePolicy';

/** Where saveForOffline reads and writes; the browser's own by default. */
export interface SaveEnv {
  caches: CacheStorage;
  fetch: typeof fetch;
  origin: string;
  apiBase: string;
  spriteBase: string;
}

const browserEnv = (): SaveEnv | undefined =>
  typeof window === 'undefined' || !('caches' in window)
    ? undefined
    : {
        caches: window.caches,
        fetch: window.fetch.bind(window),
        origin: window.location.origin,
        apiBase: API_BASE_URL,
        spriteBase: SPRITE_BASE_URL
      };

/**
 * Saves what a captured species' card and detail page read (its records,
 * its evolution chain, the artwork of every stage) into the caches the
 * service worker answers from, so it can be browsed offline without ever
 * having been opened. Already saved species are not fetched again.
 *
 * Resolves true when the species' records are saved. Never rejects: no
 * network or no Cache Storage only means "not saved yet", and the next
 * visit to the collection tries again.
 */
export const saveForOffline = async (
  pokemon: { name: string; id?: number },
  env: SaveEnv | undefined = browserEnv()
): Promise<boolean> => {
  try {
    if (!env?.caches) return false;
    const [api, sprites] = await Promise.all([env.caches.open(API_CACHE), env.caches.open(SPRITE_CACHE)]);
    const { data, artwork } = speciesUrls(pokemon.name, pokemon.id, env.apiBase, env.spriteBase, env.origin);
    const saved = await Promise.all(
      [...data, ...artwork].map((url) => (url.endsWith('.png') ? sprites : api).match(url))
    );
    if (artwork.length && saved.every(Boolean)) return true;

    /** Fetches url and keeps the answer when it is a real one; returns it, or null. */
    const keep = async (cache: Cache, url: string, init?: RequestInit): Promise<Response | null> => {
      try {
        const response = await env.fetch(url, init);
        if (!response.ok && response.type !== 'opaque') return null;
        await cache.put(url, response.clone());
        return response;
      } catch {
        return null;
      }
    };

    const [record, speciesRecord] = await Promise.all(data.map((url) => keep(api, url)));
    const ids = new Set<number>();
    if (typeof pokemon.id === 'number') ids.add(pokemon.id);
    if (record) {
      const { id } = (await record.json()) as { id?: number };
      if (typeof id === 'number') ids.add(id);
    }
    if (speciesRecord) {
      const species = (await speciesRecord.json()) as { evolution_chain?: { url?: string } | null };
      const chainId = getIdFromURL(species.evolution_chain?.url ?? '');
      if (typeof chainId === 'number' && !Number.isNaN(chainId)) {
        const chain = await keep(api, evolutionChainUrl(chainId, env.apiBase, env.origin));
        if (chain) {
          const body = (await chain.json()) as { chain?: ChainLink };
          flattenChain(body.chain).forEach((stage) => typeof stage.id === 'number' && ids.add(stage.id));
        }
      }
    }
    // As an <img> loads it: cross-origin artwork comes back opaque, which is still usable.
    await Promise.all(
      Array.from(ids).map((id) => keep(sprites, artworkUrl(id, env.spriteBase, env.origin), { mode: 'no-cors' }))
    );
    return record !== null && speciesRecord !== null;
  } catch {
    return false;
  }
};

/**
 * saveForOffline for a capture in this build. Builds that read from
 * GraphQL (POST, which Cache Storage cannot key) have nothing to save.
 */
export const saveCaptureForOffline = (pokemon: { name: string; id?: number }): Promise<boolean> =>
  GRAPHQL_URL ? Promise.resolve(false) : saveForOffline(pokemon);
