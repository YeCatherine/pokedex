/**
 * The catalogue client id (docs/adr/0011-catalogues-per-client.md).
 *
 * pokedex-api answers every /catalogues request with an opaque, signed id in
 * X-Pokedex-Client. Sending it back keeps this browser's catalogues its own
 * even when its address changes (another network, a proxy). The id is kept
 * in localStorage; without storage it lasts as long as the page.
 *
 * A browser that holds no id yet sends X-Pokedex-Client: new, so the API
 * mints a fresh random one instead of the id of its address. Otherwise
 * everyone behind one NAT would share (and keep) one namespace.
 */

export const CLIENT_HEADER = 'x-pokedex-client';
export const CLIENT_KEY = 'pokedex-catalogue-client';
/** Sent when this browser holds no id: "give me a fresh one". */
export const NEW_CLIENT = 'new';
/** The shape pokedex-api signs: <base>.<mac>, each 22 base64url characters. */
const FORMAT = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/;

let inMemory: string | undefined;

export const readClientId = (): string | undefined => {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(CLIENT_KEY);
  } catch {
    // Storage refused: fall back to this page's copy.
  }
  const id = stored ?? inMemory;
  return id && FORMAT.test(id) ? id : undefined;
};

/** Keeps the id a response carries; anything that is not an id is ignored. */
export const rememberClientId = (res: { headers?: { get(name: string): string | null } }): void => {
  const id = res.headers?.get(CLIENT_HEADER);
  if (!id || !FORMAT.test(id)) return;
  inMemory = id;
  try {
    window.localStorage.setItem(CLIENT_KEY, id);
  } catch {
    // Storage refused: the id lasts this page only.
  }
};

/** The request's headers plus the client id, or a request for a fresh one. */
export const withClientId = (headers: Record<string, string> = {}): Record<string, string> => ({
  ...headers,
  [CLIENT_HEADER]: readClientId() ?? NEW_CLIENT
});

/**
 * fetch for /catalogues: sends the client id (or `new`) and keeps the one the answer
 * carries (the stream's answer too). Same signature as fetch, so it can be
 * handed to @pokedex/core's askStream.
 */
export const clientFetch = async (
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}
): Promise<Response> => {
  const res = await fetch(url, { ...init, headers: withClientId(init.headers) });
  rememberClientId(res);
  return res;
};

/** For tests: forget the page's copy. */
export const resetClientId = (): void => {
  inMemory = undefined;
};
