import { applyLegacyEnv, legacyFallbacks } from './legacyEnv';

describe('REACT_APP_* fallback for one release', () => {
  test('a VITE_ setting is used as it is', () => {
    const env = { VITE_GRAPHQL_URL: '/graphql' };
    expect(applyLegacyEnv(env)).toEqual([]);
    expect(env).toEqual({ VITE_GRAPHQL_URL: '/graphql' });
  });

  test('an old REACT_APP_ setting still works, under its VITE_ name, and is reported', () => {
    const env: Record<string, string | undefined> = { REACT_APP_GRAPHQL_URL: '/graphql' };
    expect(applyLegacyEnv(env)).toEqual(['REACT_APP_GRAPHQL_URL']);
    expect(env.VITE_GRAPHQL_URL).toBe('/graphql');
  });

  test('VITE_ wins when both are set, even when it is empty', () => {
    const env: Record<string, string | undefined> = {
      VITE_GRAPHQL_URL: '/new',
      REACT_APP_GRAPHQL_URL: '/old',
      VITE_OPS: '',
      REACT_APP_OPS: '0'
    };
    expect(applyLegacyEnv(env)).toEqual([]);
    expect(env.VITE_GRAPHQL_URL).toBe('/new');
    expect(env.VITE_OPS).toBe('');
  });

  test('reads .env files too, and a VITE_ name in either place wins over an old one', () => {
    const fromProcess: Record<string, string | undefined> = { REACT_APP_DROPS: '1', REACT_APP_OPS: '0' };
    const fromFiles = { REACT_APP_BUILD_ID: 'abc', VITE_OPS: '1' };
    expect(applyLegacyEnv(fromProcess, fromFiles).sort()).toEqual(['REACT_APP_BUILD_ID', 'REACT_APP_DROPS']);
    expect(fromProcess.VITE_DROPS).toBe('1');
    expect(fromProcess.VITE_BUILD_ID).toBe('abc');
    expect(fromProcess.VITE_OPS).toBeUndefined();
  });

  test('the process environment wins over .env files, as in Vite', () => {
    const env: Record<string, string | undefined> = { REACT_APP_LOGO_URL: '/env.svg' };
    applyLegacyEnv(env, { REACT_APP_LOGO_URL: '/file.svg' });
    expect(env.VITE_LOGO_URL).toBe('/env.svg');
  });

  test('leaves other variables alone', () => {
    expect(legacyFallbacks({ PORT: '3001', NODE_ENV: 'test', REACT_APP_X: undefined })).toEqual({});
  });
});
