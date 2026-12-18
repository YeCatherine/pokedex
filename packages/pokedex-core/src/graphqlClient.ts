import type { TypedDocumentString } from './gql/graphql';
import { DataError, DataErrorKind, unreachable } from './dataError';

export interface GraphQLFieldError {
  message: string;
  path?: Array<string | number>;
  extensions?: { code?: string };
}

export interface GraphQLResult<TData> {
  data: TData | null;
  errors: GraphQLFieldError[];
}

const KIND_BY_CODE: Record<string, DataErrorKind> = {
  UPSTREAM_TIMEOUT: 'timeout',
  UPSTREAM_UNAVAILABLE: 'unavailable',
  UPSTREAM_RATE_LIMITED: 'rate_limited',
  UPSTREAM_MALFORMED: 'malformed',
  BAD_USER_INPUT: 'bad_request',
  SEARCH_UNAVAILABLE: 'unavailable',
  SEARCH_TIMEOUT: 'timeout'
};

/** DataError for a field error reported by the API. */
export const fieldError = (error: GraphQLFieldError): DataError =>
  new DataError(KIND_BY_CODE[error.extensions?.code ?? ''] ?? 'internal', error.message);

/**
 * POSTs a typed document. Transport and request failures throw a
 * DataError; field errors come back next to whatever data was resolved.
 * With an aborted signal it rejects with the abort error instead.
 */
export async function graphqlRequest<TData, TVariables>(
  url: string,
  document: TypedDocumentString<TData, TVariables>,
  variables: TVariables,
  init: { signal?: AbortSignal } = {}
): Promise<GraphQLResult<TData>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: document.toString(), variables }),
      signal: init.signal
    });
  } catch (error) {
    // A cancelled request is not a failure; let the caller see the abort.
    if (init.signal?.aborted) throw error;
    throw unreachable();
  }
  if (response.status === 429) throw new DataError('rate_limited', 'Too many requests');
  let body: { data?: TData | null; errors?: GraphQLFieldError[] };
  try {
    body = await response.json();
  } catch {
    throw new DataError('malformed', `Unreadable answer (HTTP ${response.status})`);
  }
  if (response.status !== 200) {
    const message = body.errors?.[0]?.message ?? `HTTP ${response.status}`;
    throw new DataError(response.status === 400 ? 'bad_request' : 'unavailable', message);
  }
  return { data: body.data ?? null, errors: body.errors ?? [] };
}
