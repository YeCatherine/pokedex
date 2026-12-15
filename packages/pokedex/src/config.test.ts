export {};

const loadConfig = (env: Record<string, string | undefined>) => {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  let config: typeof import('./config') | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line global-require
    config = require('./config');
  });
  process.env = saved;
  return config as typeof import('./config');
};

describe('config', () => {
  test('defaults to the public PokeAPI endpoints', () => {
    const config = loadConfig({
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

  test('normalises overridden URLs and parses the seed', () => {
    const config = loadConfig({
      REACT_APP_POKEAPI_BASE_URL: 'http://127.0.0.1:5208/api/v2',
      REACT_APP_SPRITE_BASE_URL: 'http://127.0.0.1:5208/sprites/pokemon/',
      REACT_APP_RANDOM_SEED: '7'
    });
    expect(config.API_BASE_URL).toBe('http://127.0.0.1:5208/api/v2/');
    expect(config.SPRITE_BASE_URL).toBe('http://127.0.0.1:5208/sprites/pokemon');
    expect(config.RANDOM_SEED).toBe(7);
  });

  test('ignores a non-numeric seed', () => {
    expect(loadConfig({ REACT_APP_RANDOM_SEED: 'abc' }).RANDOM_SEED).toBeUndefined();
  });
});
