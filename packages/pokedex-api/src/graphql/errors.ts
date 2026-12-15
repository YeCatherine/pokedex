import { GraphQLError, GraphQLFormattedError } from 'graphql';
import { UpstreamError, UpstreamErrorKind } from '../upstream/pokeapi.client';

const UPSTREAM_CODES: Record<UpstreamErrorKind, string> = {
  not_found: 'NOT_FOUND',
  timeout: 'UPSTREAM_TIMEOUT',
  unavailable: 'UPSTREAM_UNAVAILABLE',
  rate_limited: 'UPSTREAM_RATE_LIMITED',
  malformed: 'UPSTREAM_MALFORMED'
};

/** Error for invalid arguments; reported with code BAD_USER_INPUT. */
export const badInput = (message: string): GraphQLError =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

/**
 * Client-facing error: upstream failures get a stable code, errors raised
 * on purpose keep theirs, and anything unexpected is reduced to a generic
 * INTERNAL_SERVER_ERROR (the cause is passed to `log`).
 */
export const formatError = (error: GraphQLError, log: (cause: unknown) => void): GraphQLFormattedError => {
  const cause = error.originalError;
  const base = { locations: error.locations, path: error.path };
  if (cause instanceof UpstreamError) {
    return { ...base, message: cause.message, extensions: { code: UPSTREAM_CODES[cause.kind] } };
  }
  if (!cause || cause instanceof GraphQLError) {
    const code = (cause ?? error).extensions?.code;
    return { ...base, message: error.message, extensions: { code: typeof code === 'string' ? code : 'INTERNAL_SERVER_ERROR' } };
  }
  log(cause);
  return { ...base, message: 'Internal server error', extensions: { code: 'INTERNAL_SERVER_ERROR' } };
};
