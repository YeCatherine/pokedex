import { STATIC_QUERY_DIR, staticApiFile, staticApiUrl, toStaticRequest } from './staticApi';

describe('staticApiFile', () => {
  test.each([
    ['/pokemon/7', 'pokemon/7.json'],
    ['pokemon/fernlynx', 'pokemon/fernlynx.json'],
    ['/pokemon-species/cloudseal/', 'pokemon-species/cloudseal.json'],
    ['/evolution-chain/3', 'evolution-chain/3.json'],
    ['/move/tide-slap', 'move/tide-slap.json'],
    ['/language', 'language.json'],
    ['', 'index.json']
  ])('%s -> %s', (url, file) => {
    expect(staticApiFile(url)).toBe(file);
  });

  test('a query string becomes a file in the query directory', () => {
    expect(STATIC_QUERY_DIR).toBe('__q');
    expect(staticApiFile('/pokemon-species?limit=1200')).toBe('pokemon-species/__q/limit=1200.json');
  });

  test('query parameters are sorted, so their order does not matter', () => {
    const a = staticApiFile('/pokemon?offset=0&limit=30');
    const b = staticApiFile('/pokemon?limit=30&offset=0');
    expect(a).toBe('pokemon/__q/limit=30&offset=0.json');
    expect(b).toBe(a);
  });

  test("axios params merge with the URL's query; empty values are dropped", () => {
    expect(staticApiFile('/pokemon', { offset: 30, limit: 30, skip: undefined, none: null })).toBe(
      'pokemon/__q/limit=30&offset=30.json'
    );
    expect(staticApiFile('/pokemon?limit=30', new URLSearchParams({ offset: '60' }))).toBe(
      'pokemon/__q/limit=30&offset=60.json'
    );
  });

  test('names are lower-cased (PokeAPI names are lower-case); query values keep their case', () => {
    expect(staticApiFile('/Pokemon/Fernlynx')).toBe('pokemon/fernlynx.json');
    expect(staticApiFile('/pokemon?name=Fern')).toBe('pokemon/__q/name=Fern.json');
  });

  test('cannot leave the data directory, and encodes what is not path-safe', () => {
    expect(staticApiFile('/../../index.html')).toBe('index.html.json');
    expect(staticApiFile('/pokemon/./a%20b')).toBe('pokemon/a%20b.json');
    expect(staticApiFile('/pokemon?q=a b&x=1')).toBe('pokemon/__q/q=a%20b&x=1.json');
    expect(staticApiFile('/pokemon/%E0%A4%A')).toBe('pokemon/%25e0%25a4%25a.json');
  });
});

describe('staticApiUrl', () => {
  const base = '/pokedex-monorepo/demo-data/api/v2/';
  const origin = 'https://yecatherine.github.io';

  test('maps URLs under the API base to their static file', () => {
    expect(staticApiUrl(`${origin}${base}pokemon/fernlynx`, base, origin)).toBe(
      `${origin}${base}pokemon/fernlynx.json`
    );
    expect(staticApiUrl(`${origin}${base}evolution-chain/5`, base, origin)).toBe(
      `${origin}${base}evolution-chain/5.json`
    );
  });

  test('leaves every other URL alone', () => {
    const sprite = `${origin}/pokedex-monorepo/demo-data/sprites/pokemon/1.png`;
    expect(staticApiUrl(sprite, base, origin)).toBe(sprite);
    expect(staticApiUrl('https://pokeapi.co/api/v2/pokemon/1', base, origin)).toBe(
      'https://pokeapi.co/api/v2/pokemon/1'
    );
  });
});

describe('toStaticRequest', () => {
  test('rewrites a GET to its file and drops the params', () => {
    expect(toStaticRequest({ method: 'get', url: '/pokemon-species', params: { limit: 1200 } })).toEqual({
      method: 'get',
      url: 'pokemon-species/__q/limit=1200.json',
      params: undefined
    });
    expect(toStaticRequest({ url: '/pokemon/7' }).url).toBe('pokemon/7.json');
  });

  test('keeps the rest of the config (signal, headers)', () => {
    const signal = new AbortController().signal;
    const out = toStaticRequest({ method: 'GET', url: '/move/tide-slap', signal, headers: { a: '1' } });
    expect(out).toMatchObject({ url: 'move/tide-slap.json', signal, headers: { a: '1' } });
  });

  test('passes other methods through unchanged', () => {
    const post = { method: 'post', url: '/pokemon', params: { a: 1 } };
    expect(toStaticRequest(post)).toBe(post);
  });
});
