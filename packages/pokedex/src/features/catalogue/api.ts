import { EN, type MessageKey, type Translator } from '../../i18n';
import { clientFetch } from './clientId';
import type { CatalogueInfo, CatalogueMapping } from './types';

/** pokedex-api serves /catalogues next to /graphql. */
export const apiBase = (graphqlUrl: string): string => graphqlUrl.replace(/\/graphql\/?$/, '');

/**
 * A refused or failed request. `key` is the sentence in the app's words
 * (translated on the page); without one, `message` is the server's own
 * English explanation of a 4xx.
 */
export class CatalogueError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly key: MessageKey | null = null
  ) {
    super(message);
  }
}

const fail = (status: number, code: string, key: MessageKey) => new CatalogueError(status, code, EN.t(key), key);

/** What the page shows for an error, and whether it is the server's English rather than the chosen language. */
export const catalogueErrorText = (error: CatalogueError, t: Translator['t']): { text: string; english: boolean } =>
  error.key ? { text: t(error.key), english: false } : { text: error.message, english: true };

export const GONE_KEY: MessageKey = 'catalogue.gone';

async function send<T>(
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> }
): Promise<T> {
  let res: Response;
  try {
    res = await clientFetch(url, init);
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw fail(0, 'network', 'error.network');
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && body) return body as T;
  const code = typeof body?.code === 'string' ? body.code : 'unavailable';
  if (res.status === 404) throw fail(404, code, GONE_KEY);
  if (res.status === 429) throw fail(429, 'rate_limited', 'error.rate_limited');
  if (res.status >= 400 && res.status < 500 && typeof body?.message === 'string')
    throw new CatalogueError(res.status, code, body.message);
  throw fail(res.status, code, 'error.unavailable');
}

export interface UploadRequest {
  name: string;
  content: string;
  format?: 'csv' | 'json';
  mapping?: CatalogueMapping;
}

export const uploadCatalogue = (base: string, upload: UploadRequest, signal?: AbortSignal): Promise<CatalogueInfo> =>
  send(`${base}/catalogues`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(upload),
    signal
  });

export const catalogueInfo = (base: string, id: string, signal?: AbortSignal): Promise<CatalogueInfo> =>
  send(`${base}/catalogues/${encodeURIComponent(id)}`, { method: 'GET', signal });

export const catalogueStreamUrl = (base: string, id: string): string =>
  `${base}/catalogues/${encodeURIComponent(id)}/search/stream`;

/** A chosen file as text (Blob.text where there is one, FileReader elsewhere). */
export const readText = (file: Blob): Promise<string> =>
  typeof file.text === 'function'
    ? file.text()
    : new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
      });
