import { afterEach, vi } from 'vitest';
import type { AxiosAdapter, AxiosInstance } from 'axios';

/** A fresh http-common built with the given settings, answering with the config it would have sent. */
const loadHttp = async (env: Record<string, string>): Promise<AxiosInstance> => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  vi.resetModules();
  const http = (await import('./http-common')).default;
  const echo: AxiosAdapter = async (config) => ({
    data: { baseURL: config.baseURL, url: config.url, params: config.params },
    status: 200,
    statusText: 'OK',
    headers: {},
    config
  });
  http.defaults.adapter = echo;
  return http;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('http-common', () => {
  test('by default requests go to the API as written (no static mapping)', async () => {
    const http = await loadHttp({ VITE_STATIC_API: '', VITE_POKEAPI_BASE_URL: 'https://pokeapi.co/api/v2/' });
    expect((await http.get('/pokemon-species?limit=1200')).data).toEqual({
      baseURL: 'https://pokeapi.co/api/v2/',
      url: '/pokemon-species?limit=1200'
    });
    expect((await http.get('/pokemon/7', { params: { a: 1 } })).data.params).toEqual({ a: 1 });
  });

  test('the static demo reads each answer from its JSON file under the same base', async () => {
    const http = await loadHttp({
      VITE_STATIC_API: '1',
      VITE_POKEAPI_BASE_URL: '/pokedex-monorepo/demo-data/api/v2/'
    });
    expect((await http.get('/pokemon-species?limit=1200')).data).toEqual({
      baseURL: '/pokedex-monorepo/demo-data/api/v2/',
      url: 'pokemon-species/__q/limit=1200.json'
    });
    expect((await http.get('/pokemon/Fernlynx')).data.url).toBe('pokemon/fernlynx.json');
  });
});
