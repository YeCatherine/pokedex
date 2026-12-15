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
    expect(config.SPRITE_BASE_URL).toBe(
      'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon'
    );
    expect(config.RANDOM_SEED).toBeUndefined();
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

  test('ignores a non-numeric seed', async () => {
    expect((await loadConfig({ REACT_APP_RANDOM_SEED: 'abc' })).RANDOM_SEED).toBeUndefined();
  });
});
