import { API_BASE_URL, GRAPHQL_URL, SPRITE_BASE_URL, STATIC_API } from '../config';
import { getIdFromURL } from '../shared/data/Common';
import { ChainLink, flattenChain } from '../shared/data/evolution';
import { staticApiUrl } from '../shared/data/staticApi';
import { artworkUrl, evolutionChainUrl, SAVED_CACHE, speciesUrls } from './cachePolicy';

/** Where saveForOffline reads and writes; the browser's own by default. */
export interface SaveEnv {
  caches: CacheStorage;
  fetch: typeof fetch;
  origin: string;
  apiBase: string;
  spriteBase: string;
  /** The static demo's API answers are files (staticApi.ts): data URLs are saved under their file's URL. */
  staticApi?: boolean;
}

const browserEnv = (): SaveEnv | undefined =>
  typeof window === 'undefined' || !('caches' in window)
    ? undefined
    : {
        caches: window.caches,
        fetch: window.fetch.bind(window),
        origin: window.location.origin,
        apiBase: API_BASE_URL,
        spriteBase: SPRITE_BASE_URL,
        staticApi: STATIC_API
      };

/**
 * Saves what a captured species' card and detail page read (its records,
 * its evolution chain, the artwork of every stage) into the saved-species
 * cache, which the service worker answers from when its browsing caches
 * have nothing and which browsing can never evict. Artwork is fetched with
 * CORS and kept only when the answer is real (200). Already saved species
 * are not fetched again.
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
    const store = await env.caches.open(SAVED_CACHE);
    // The URL the app (and so the service worker) requests for a record.
    const dataUrl = (url: string) => (env.staticApi ? staticApiUrl(url, env.apiBase, env.origin) : url);
    const urls = speciesUrls(pokemon.name, pokemon.id, env.apiBase, env.spriteBase, env.origin);
    const data = urls.data.map(dataUrl);
    const { artwork } = urls;
    const saved = await Promise.all([...data, ...artwork].map((url) => store.match(url)));
    if (artwork.length && saved.every(Boolean)) return true;

    /** Fetches url and keeps the answer when it is a real one; returns it, or null. */
    const keep = async (cache: Cache, url: string, init?: RequestInit): Promise<Response | null> => {
      try {
        const response = await env.fetch(url, init);
        if (response.status !== 200) return null;
        await cache.put(url, response.clone());
        return response;
      } catch {
        return null;
      }
    };

    const [record, speciesRecord] = await Promise.all(data.map((url) => keep(store, url)));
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
        const chain = await keep(store, dataUrl(evolutionChainUrl(chainId, env.apiBase, env.origin)));
        if (chain) {
          const body = (await chain.json()) as { chain?: ChainLink };
          flattenChain(body.chain).forEach((stage) => typeof stage.id === 'number' && ids.add(stage.id));
        }
      }
    }
    // With CORS, so a cross-origin answer is a real one (status known, size counted honestly).
    await Promise.all(
      Array.from(ids).map((id) => keep(store, artworkUrl(id, env.spriteBase, env.origin), { mode: 'cors' }))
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
