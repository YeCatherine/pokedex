import type { OpsSummary } from './types';

/** pokedex-api serves /ops next to /graphql. */
export const apiBase = (graphqlUrl: string): string => graphqlUrl.replace(/\/graphql\/?$/, '');

/** network: no answer; status: an HTTP error; shape: an answer that is not a summary. */
export type OpsErrorKind = 'network' | 'status' | 'shape';

export class OpsError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly kind: OpsErrorKind = 'status',
    /** From Retry-After on a 429/503, when the answer had one the page may read. */
    readonly retryAfterMs?: number
  ) {
    super(message);
  }
}

/** Retry-After as milliseconds: delay-seconds or an HTTP date; undefined when absent or unreadable. */
export const retryAfterMs = (value: string | null | undefined, now = Date.now()): number | undefined => {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  // An HTTP date names its day and month; Date.parse would read "-5" as a year.
  const at = /[A-Za-z]/.test(trimmed) ? Date.parse(trimmed) : NaN;
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
};

/** GET /ops/summary; throws OpsError with its kind (the page words it) and an English message. */
export async function fetchOpsSummary(base: string, signal?: AbortSignal): Promise<OpsSummary> {
  let res: Response;
  try {
    res = await fetch(`${base}/ops/summary`, { method: 'GET', headers: { accept: 'application/json' }, signal });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new OpsError(0, 'the server could not be reached', 'network');
  }
  if (!res.ok)
    throw new OpsError(
      res.status,
      `the server answered ${res.status}`,
      'status',
      retryAfterMs(res.headers?.get('retry-after'))
    );
  const body = (await res.json().catch(() => null)) as OpsSummary | null;
  if (!body || typeof body !== 'object' || !body.api)
    throw new OpsError(res.status, 'the answer was not an Ops summary', 'shape');
  return body;
}
