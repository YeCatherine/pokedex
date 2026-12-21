import { afterEach, vi } from 'vitest';

/** Loads a fresh copy of ./config with the given build-time settings. */
const loadConfig = async (env: Record<string, string>) => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  vi.resetModules();
  return import('./config');
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('config', () => {
  test('defaults to the public PokeAPI endpoints', async () => {
    const config = await loadConfig({
      REACT_APP_POKEAPI_BASE_URL: '',
      REACT_APP_SPRITE_BASE_URL: '',
      REACT_APP_RANDOM_SEED: ''
    });
    expect(config.API_BASE_URL).toBe('https://pokeapi.co/api/v2/');
    expect(config.SPRITE_BASE_URL).toBe('https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon');
    expect(config.RANDOM_SEED).toBeUndefined();
  });

  test('the header logo is the bundled Pokédex wordmark, not a third-party brand', async () => {
    const config = await loadConfig({ REACT_APP_LOGO_URL: '' });
    expect(config.LOGO_URL).toBe(`${import.meta.env.BASE_URL}logo.svg`);
    expect(config.LOGO_URL).not.toMatch(/^https?:/);
  });

  test('normalises overridden URLs and parses the seed', async () => {
    const config = await loadConfig({
      REACT_APP_POKEAPI_BASE_URL: 'http://127.0.0.1:5208/api/v2',
      REACT_APP_SPRITE_BASE_URL: 'http://127.0.0.1:5208/sprites/pokemon/',
      REACT_APP_RANDOM_SEED: '7'
    });
    expect(config.API_BASE_URL).toBe('http://127.0.0.1:5208/api/v2/');
    expect(config.SPRITE_BASE_URL).toBe('http://127.0.0.1:5208/sprites/pokemon');
    expect(config.RANDOM_SEED).toBe(7);
  });

  test('Ops is on in web builds with the API unless REACT_APP_OPS is 0', async () => {
    const api = { REACT_APP_GRAPHQL_URL: '/graphql', REACT_APP_DESKTOP: '' };
    expect((await loadConfig({ ...api, REACT_APP_OPS: '' })).OPS_AVAILABLE).toBe(true);
    expect((await loadConfig({ ...api, REACT_APP_OPS: '1' })).OPS_AVAILABLE).toBe(true);
    expect((await loadConfig({ ...api, REACT_APP_OPS: '0' })).OPS_AVAILABLE).toBe(false);
    expect((await loadConfig({ REACT_APP_GRAPHQL_URL: '', REACT_APP_OPS: '1' })).OPS_AVAILABLE).toBe(false);
    expect((await loadConfig({ ...api, REACT_APP_DESKTOP: '1', REACT_APP_OPS: '1' })).OPS_AVAILABLE).toBe(false);
  });

  test('ignores a non-numeric seed', async () => {
    expect((await loadConfig({ REACT_APP_RANDOM_SEED: 'abc' })).RANDOM_SEED).toBeUndefined();
  });
});
