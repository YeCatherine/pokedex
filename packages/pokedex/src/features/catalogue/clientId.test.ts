import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { catalogueInfo, uploadCatalogue } from './api';
import { CLIENT_HEADER, CLIENT_KEY, clientFetch, readClientId, resetClientId } from './clientId';

/** A client id as pokedex-api signs it: <22 base64url>.<22 base64url>. */
const ID = `${'a'.repeat(22)}.${'b'.repeat(22)}`;
const OTHER = `${'c'.repeat(22)}.${'d'.repeat(22)}`;

const response = (status: number, body: unknown, client?: string) => ({
  ok: status < 400,
  status,
  headers: new Headers(client ? { [CLIENT_HEADER]: client } : {}),
  json: async () => body,
  body: null
});

const sentHeader = (call: unknown[]): string | undefined => {
  const init = call[1] as RequestInit;
  return new Headers(init.headers).get(CLIENT_HEADER) ?? undefined;
};

beforeEach(() => {
  window.localStorage.clear();
  resetClientId();
});
afterEach(() => vi.unstubAllGlobals());

describe('catalogue client id', () => {
  test('is kept from the first /catalogues answer and sent with every later request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(201, { id: 'c1' }, ID))
      .mockResolvedValueOnce(response(200, { id: 'c1' }, ID));
    vi.stubGlobal('fetch', fetchMock);

    await uploadCatalogue('http://api.test', { name: 'shop', content: 'name\nx' });
    expect(sentHeader(fetchMock.mock.calls[0])).toBeUndefined();
    expect(readClientId()).toBe(ID);
    expect(window.localStorage.getItem(CLIENT_KEY)).toBe(ID);

    await catalogueInfo('http://api.test', 'c1');
    expect(sentHeader(fetchMock.mock.calls[1])).toBe(ID);
  });

  test('an error answer still carries (and updates) the id', async () => {
    window.localStorage.setItem(CLIENT_KEY, ID);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(404, { code: 'not_found' }, OTHER)));
    await expect(catalogueInfo('http://api.test', 'gone')).rejects.toThrow();
    expect(readClientId()).toBe(OTHER);
  });

  test('the stream request sends the id and keeps the one it answers with', async () => {
    window.localStorage.setItem(CLIENT_KEY, ID);
    const fetchMock = vi.fn().mockResolvedValue(response(200, null, OTHER));
    vi.stubGlobal('fetch', fetchMock);
    await clientFetch('http://api.test/catalogues/c1/search/stream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    expect(sentHeader(fetchMock.mock.calls[0])).toBe(ID);
    expect(new Headers((fetchMock.mock.calls[0][1] as RequestInit).headers).get('content-type')).toBe(
      'application/json'
    );
    expect(readClientId()).toBe(OTHER);
  });

  test('ignores a header that is not a client id, and storage that refuses', async () => {
    window.localStorage.setItem(CLIENT_KEY, 'not an id');
    expect(readClientId()).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(200, { id: 'c1' }, '<script>')));
    await catalogueInfo('http://api.test', 'c1');
    expect(readClientId()).toBeUndefined();

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(200, { id: 'c1' }, ID)));
    await expect(catalogueInfo('http://api.test', 'c1')).resolves.toEqual({ id: 'c1' });
    setItem.mockRestore();
  });
});
