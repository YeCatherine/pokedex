import { afterEach, vi } from 'vitest';
import { graphqlRequest } from './graphqlClient';
import { POKEMON_DETAIL } from './queries';

const URL = 'http://api.test/graphql';
const reply = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('graphqlRequest', () => {
  test('POSTs the typed document with its variables', async () => {
    reply(200, { data: { pokemon: null } });
    await expect(graphqlRequest(URL, POKEMON_DETAIL, { name: 'cloudseal' })).resolves.toEqual({
      data: { pokemon: null },
      errors: []
    });
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toBe(URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    const body = JSON.parse(init.body as string);
    expect(body.variables).toEqual({ name: 'cloudseal' });
    expect(body.query).toContain('query PokemonDetail($name: String!)');
  });

  test('returns field errors next to partial data', async () => {
    const errors = [{ message: 'down', path: ['pokemon', 'species'], extensions: { code: 'UPSTREAM_UNAVAILABLE' } }];
    reply(200, { data: { pokemon: { id: 1 } }, errors });
    await expect(graphqlRequest(URL, POKEMON_DETAIL, { name: 'x' })).resolves.toEqual({
      data: { pokemon: { id: 1 } },
      errors
    });
  });

  test.each([
    [
      'network',
      () =>
        vi.stubGlobal(
          'fetch',
          vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))
        )
    ],
    ['rate_limited', () => reply(429, { statusCode: 429 })],
    ['bad_request', () => reply(400, { errors: [{ message: 'Syntax Error' }] })],
    ['unavailable', () => reply(502, { statusCode: 502 })],
    ['malformed', () => reply(200, '<html>')]
  ])('throws a %s DataError', async (kind, setup) => {
    setup();
    await expect(graphqlRequest(URL, POKEMON_DETAIL, { name: 'x' })).rejects.toMatchObject({ name: 'DataError', kind });
  });
});
