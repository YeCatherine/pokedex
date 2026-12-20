import { describeDataError } from '@pokedex/core';
import type { CatalogueInfo, CatalogueMapping } from './types';

/** pokedex-api serves /catalogues next to /graphql. */
export const apiBase = (graphqlUrl: string): string => graphqlUrl.replace(/\/graphql\/?$/, '');

/** A refused or failed request, with the message the page shows. */
export class CatalogueError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const GONE = 'This catalogue is no longer held by the server (it keeps a few at a time). Upload the file again.';

async function send<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new CatalogueError(0, 'network', describeDataError('network'));
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && body) return body as T;
  const code = typeof body?.code === 'string' ? body.code : 'unavailable';
  if (res.status === 404) throw new CatalogueError(404, code, GONE);
  if (res.status === 429) throw new CatalogueError(429, 'rate_limited', describeDataError('rate_limited'));
  if (res.status >= 400 && res.status < 500 && typeof body?.message === 'string')
    throw new CatalogueError(res.status, code, body.message);
  throw new CatalogueError(res.status, code, describeDataError('unavailable'));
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

export { GONE };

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
