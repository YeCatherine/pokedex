import type { OpsSummary } from './types';

/** pokedex-api serves /ops next to /graphql. */
export const apiBase = (graphqlUrl: string): string => graphqlUrl.replace(/\/graphql\/?$/, '');

/** network: no answer; status: an HTTP error; shape: an answer that is not a summary. */
export type OpsErrorKind = 'network' | 'status' | 'shape';

export class OpsError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly kind: OpsErrorKind = 'status'
  ) {
    super(message);
  }
}

/** GET /ops/summary; throws OpsError with its kind (the page words it) and an English message. */
export async function fetchOpsSummary(base: string, signal?: AbortSignal): Promise<OpsSummary> {
  let res: Response;
  try {
    res = await fetch(`${base}/ops/summary`, { method: 'GET', headers: { accept: 'application/json' }, signal });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new OpsError(0, 'the server could not be reached', 'network');
  }
  if (!res.ok) throw new OpsError(res.status, `the server answered ${res.status}`);
  const body = (await res.json().catch(() => null)) as OpsSummary | null;
  if (!body || typeof body !== 'object' || !body.api)
    throw new OpsError(res.status, 'the answer was not an Ops summary', 'shape');
  return body;
}
