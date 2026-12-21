/**
 * The static demo (VITE_STATIC_API=1, scripts/build-pages-demo.mjs) has no
 * API server: every REST answer the app can ask for is a JSON file in the
 * build, and a static host cannot answer query strings. These pure
 * functions map a request to the file that holds its answer, so the build
 * script (which writes the files) and the app (which reads them) agree on
 * every path:
 *
 *   pokemon/7                    -> pokemon/7.json
 *   pokemon-species?limit=1200   -> pokemon-species/__q/limit=1200.json
 *   /language/                   -> language.json
 *
 * Paths are lower-cased (PokeAPI names are lower-case) and query parameters
 * sorted, so the same request always maps to the same file.
 */

/** Directory that holds the answers to requests with a query string. */
export const STATIC_QUERY_DIR = '__q';

type Params = Record<string, unknown> | URLSearchParams | undefined | null;

const paramEntries = (params: Params): Array<[string, string]> => {
  if (!params) return [];
  if (params instanceof URLSearchParams) return Array.from(params.entries());
  return Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => [key, String(value)]);
};

const safeDecode = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/**
 * The file (relative to the API base, no leading slash) that answers a GET
 * of `url` (relative to the API base, with or without a query string) with
 * `params` (axios' `params`, merged into the query).
 */
export const staticApiFile = (url: string, params?: Params): string => {
  const [rawPath, rawQuery = ''] = url.split('#')[0].split('?');
  const segments = rawPath
    .split('/')
    .map((segment) => safeDecode(segment).toLowerCase())
    // No way out of the data directory, and no empty segments from doubled slashes.
    .filter((segment) => segment !== '' && segment !== '.' && segment !== '..')
    .map(encodeURIComponent);
  const path = segments.length ? segments.join('/') : 'index';
  const query = [...paramEntries(new URLSearchParams(rawQuery)), ...paramEntries(params)]
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .sort();
  return query.length ? `${path}/${STATIC_QUERY_DIR}/${query.join('&')}.json` : `${path}.json`;
};

/**
 * For URLs the app builds itself (the offline save of a capture): the
 * absolute URL of the static file that answers `url` when it is under
 * `apiBase`; any other URL is returned unchanged.
 */
export const staticApiUrl = (url: string, apiBase: string, origin: string): string => {
  const base = new URL(apiBase, origin).href.replace(/\/?$/, '/');
  if (!url.startsWith(base)) return url;
  return `${base}${staticApiFile(url.slice(base.length))}`;
};

/** An axios request config, reduced to what the static mapping reads and writes. */
export interface StaticRequestConfig {
  method?: string;
  url?: string;
  params?: unknown;
}

/**
 * axios request interceptor for the static demo: a GET goes to its JSON
 * file instead (same base URL), with no query string left for the host to
 * ignore. Other methods pass unchanged (the static demo makes none).
 */
export const toStaticRequest = <C extends StaticRequestConfig>(config: C): C => {
  if ((config.method ?? 'get').toLowerCase() !== 'get') return config;
  return { ...config, url: staticApiFile(config.url ?? '', config.params as Params), params: undefined };
};
