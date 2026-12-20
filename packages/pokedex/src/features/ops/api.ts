import type { OpsSummary } from './types';

/** pokedex-api serves /ops next to /graphql. */
export const apiBase = (graphqlUrl: string): string => graphqlUrl.replace(/\/graphql\/?$/, '');

export class OpsError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

/** GET /ops/summary; throws OpsError with a sentence the page can show. */
export async function fetchOpsSummary(base: string, signal?: AbortSignal): Promise<OpsSummary> {
  let res: Response;
  try {
    res = await fetch(`${base}/ops/summary`, { method: 'GET', headers: { accept: 'application/json' }, signal });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new OpsError(0, 'the server could not be reached');
  }
  if (!res.ok) throw new OpsError(res.status, `the server answered ${res.status}`);
  const body = (await res.json().catch(() => null)) as OpsSummary | null;
  if (!body || typeof body !== 'object' || !body.api)
    throw new OpsError(res.status, 'the answer was not an Ops summary');
  return body;
}
