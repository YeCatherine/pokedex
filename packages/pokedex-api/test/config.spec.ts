import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('uses the documented defaults', () => {
    expect(loadConfig({})).toEqual({
      upstreamBaseUrl: 'https://pokeapi.co/api/v2/',
      upstreamTimeoutMs: 5000,
      cacheTtlMs: 3600000,
      cacheStaleIfErrorMs: 86400000,
      staleTimeoutMs: 300,
      failureBackoffMs: 10000,
      cacheMaxEntries: 500,
      graphqlBatchSize: 10,
      trustProxyHops: 0,
      rateLimit: 120,
      rateLimitWindowMs: 60000,
      readBudget: 600,
      upstreamBudget: 1200,
      upstreamBudgetWindowMs: 60000,
      notFoundTtlMs: 60000,
      searchServiceUrl: '',
      searchTimeoutMs: 2000,
      searchAnswerTimeoutMs: 20000,
      dropsServiceUrl: '',
      dropsTimeoutMs: 2000,
      catalogueMaxBytes: 1_000_000,
      catalogueTimeoutMs: 15000,
      catalogueUploadLimit: 10,
      clientIdSecret: '',
      opsRateLimit: 120,
      opsSearchCacheMs: 1500,
      opsToken: '',
      corsOrigins: [],
      port: 3100,
      host: '127.0.0.1'
    });
  });

  it('reads overrides and normalises the upstream URL and origins', () => {
    const config = loadConfig({
      POKEAPI_UPSTREAM_URL: 'http://127.0.0.1:5208/api/v2',
      UPSTREAM_TIMEOUT_MS: '1500',
      CACHE_TTL_MS: '0',
      CACHE_MAX_ENTRIES: '0',
      CORS_ORIGINS: ' http://a.test , http://b.test,'
    });
    expect(config.upstreamBaseUrl).toBe('http://127.0.0.1:5208/api/v2/');
    expect([config.upstreamTimeoutMs, config.cacheTtlMs, config.cacheMaxEntries]).toEqual([1500, 0, 0]);
    expect(config.corsOrigins).toEqual(['http://a.test', 'http://b.test']);
  });

  it('treats an empty value as unset', () => {
    expect(loadConfig({ UPSTREAM_TIMEOUT_MS: '' }).upstreamTimeoutMs).toBe(5000);
  });

  it.each([
    ['UPSTREAM_TIMEOUT_MS', '0'], // axios reads 0 as "no timeout"
    ['UPSTREAM_TIMEOUT_MS', '-5'],
    ['UPSTREAM_TIMEOUT_MS', '2.5'],
    ['RATE_LIMIT', '0'],
    ['RATE_LIMIT_WINDOW_MS', '0'],
    ['CACHE_TTL_MS', 'soon'],
    ['PORT', '70000'],
    ['GRAPHQL_BATCH_SIZE', '0'],
    ['GRAPHQL_BATCH_SIZE', '101'],
    ['UPSTREAM_STALE_TIMEOUT_MS', '0'],
    ['UPSTREAM_FAILURE_BACKOFF_MS', '-1']
  ])('refuses to start with %s=%s', (name, value) => {
    expect(() => loadConfig({ [name]: value })).toThrow(new RegExp(`^${name} must be`));
  });
});
