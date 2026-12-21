/** Adapter settings; every value can be overridden through the environment. */
export interface ApiConfig {
  /** PokeAPI-compatible upstream, e.g. https://pokeapi.co/api/v2/ */
  upstreamBaseUrl: string;
  /** Abort an upstream request after this many milliseconds. */
  upstreamTimeoutMs: number;
  /** How long a validated upstream response is served from memory. */
  cacheTtlMs: number;
  /** After expiry, keep serving a cached response for this long while the upstream is failing. */
  cacheStaleIfErrorMs: number;
  /**
   * With a stale copy at hand, wait this long for the refresh before answering
   * with the copy; the refresh carries on and updates the cache if it lands.
   */
  staleTimeoutMs: number;
  /** After an outage, serve the stale copy without asking upstream for this long. */
  failureBackoffMs: number;
  /** Maximum cached responses; least recently used entries are evicted first. */
  cacheMaxEntries: number;
  /** GraphQL: most Pokémon/species keys per batch and upstream reads in flight per request. */
  graphqlBatchSize: number;
  /**
   * Proxies in front of this server whose X-Forwarded-For is trusted for the
   * client address (rate limits, read budget, catalogue namespaces). 0 when
   * clients reach it directly; 1 behind the compose nginx. Never more than
   * the proxies really there, or a client can pick its own address.
   */
  trustProxyHops: number;
  /** Requests allowed per client within rateLimitWindowMs. */
  rateLimit: number;
  rateLimitWindowMs: number;
  /**
   * Upstream reads a client's GraphQL queries may cost within
   * rateLimitWindowMs, each query charged its worst-case estimate.
   */
  readBudget: number;
  /** Upstream requests this whole server may send within upstreamBudgetWindowMs. */
  upstreamBudget: number;
  upstreamBudgetWindowMs: number;
  /** How long an upstream 404 is remembered; 0 disables it. */
  notFoundTtlMs: number;
  /** Base URL of the search service (services/search); empty turns `search` off. */
  searchServiceUrl: string;
  searchTimeoutMs: number;
  /** Streamed answers: the longest wait for the model's next piece once the matches are sent. */
  searchAnswerTimeoutMs: number;
  /** Bring your own catalogue: the largest file accepted (the search service's own limit is 1,000,000). */
  catalogueMaxBytes: number;
  /** Catalogue uploads per client per minute, on top of rateLimit: each one indexes a whole file. */
  catalogueUploadLimit: number;
  /** Signs the opaque client ids of catalogue namespaces; empty means a random secret per process. */
  clientIdSecret: string;
  /** Uploads index the whole file before answering, so they get longer than a search. */
  catalogueTimeoutMs: number;
  /** Base URL of the drops service (services/drops-rs); empty turns Drops nearby off. */
  dropsServiceUrl: string;
  dropsTimeoutMs: number;
  /** GET /ops/summary per client per minute: its own bucket, apart from rateLimit. */
  opsRateLimit: number;
  /** How long one read of the search service's summary is reused by GET /ops/summary; 0 turns it off. */
  opsSearchCacheMs: number;
  /** When set, GET /ops/summary needs `Authorization: Bearer <opsToken>`; empty leaves it open. */
  opsToken: string;
  /** Allowed CORS origins; empty list disables CORS. */
  corsOrigins: string[];
  port: number;
  host: string;
}

/**
 * Integer setting from the environment. Unset or empty means the default;
 * anything else outside [min, max] stops the start-up with a clear message
 * instead of silently running with a surprising value (UPSTREAM_TIMEOUT_MS=0,
 * for instance, would mean "never time out" to axios).
 */
const int = (env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number => {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}, got "${raw}"`);
  }
  return value;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const base = env.POKEAPI_UPSTREAM_URL || 'https://pokeapi.co/api/v2/';
  return {
    upstreamBaseUrl: base.endsWith('/') ? base : `${base}/`,
    upstreamTimeoutMs: int(env, 'UPSTREAM_TIMEOUT_MS', 5000, 1),
    cacheTtlMs: int(env, 'CACHE_TTL_MS', 60 * 60 * 1000, 0),
    cacheStaleIfErrorMs: int(env, 'CACHE_STALE_IF_ERROR_MS', 24 * 60 * 60 * 1000, 0),
    staleTimeoutMs: int(env, 'UPSTREAM_STALE_TIMEOUT_MS', 300, 1),
    failureBackoffMs: int(env, 'UPSTREAM_FAILURE_BACKOFF_MS', 10 * 1000, 0),
    cacheMaxEntries: int(env, 'CACHE_MAX_ENTRIES', 500, 0),
    graphqlBatchSize: int(env, 'GRAPHQL_BATCH_SIZE', 10, 1, 100),
    trustProxyHops: int(env, 'TRUST_PROXY_HOPS', 0, 0, 5),
    rateLimit: int(env, 'RATE_LIMIT', 120, 1),
    rateLimitWindowMs: int(env, 'RATE_LIMIT_WINDOW_MS', 60 * 1000, 1),
    readBudget: int(env, 'READ_BUDGET', 600, 1),
    upstreamBudget: int(env, 'UPSTREAM_BUDGET', 1200, 1),
    upstreamBudgetWindowMs: int(env, 'UPSTREAM_BUDGET_WINDOW_MS', 60 * 1000, 1),
    notFoundTtlMs: int(env, 'NOT_FOUND_TTL_MS', 60 * 1000, 0),
    searchServiceUrl: (env.SEARCH_SERVICE_URL || '').replace(/\/+$/, ''),
    searchTimeoutMs: int(env, 'SEARCH_TIMEOUT_MS', 2000, 1),
    searchAnswerTimeoutMs: int(env, 'SEARCH_ANSWER_TIMEOUT_MS', 20000, 1),
    catalogueMaxBytes: int(env, 'CATALOGUE_MAX_BYTES', 1_000_000, 1, 1_000_000),
    catalogueTimeoutMs: int(env, 'CATALOGUE_TIMEOUT_MS', 15000, 1),
    catalogueUploadLimit: int(env, 'CATALOGUE_UPLOAD_LIMIT', 10, 1),
    clientIdSecret: env.CLIENT_ID_SECRET || '',
    dropsServiceUrl: (env.DROPS_SERVICE_URL || '').replace(/\/+$/, ''),
    dropsTimeoutMs: int(env, 'DROPS_TIMEOUT_MS', 2000, 1),
    opsRateLimit: int(env, 'OPS_RATE_LIMIT', 120, 1),
    opsSearchCacheMs: int(env, 'OPS_SEARCH_CACHE_MS', 1500, 0, 60 * 1000),
    opsToken: (env.OPS_TOKEN || '').trim(),
    corsOrigins: (env.CORS_ORIGINS || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    port: int(env, 'PORT', 3100, 0, 65535),
    host: env.HOST || '127.0.0.1'
  };
}
