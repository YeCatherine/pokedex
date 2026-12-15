/** Why loading data failed, independent of REST or GraphQL. */
export type DataErrorKind =
  | 'network'
  | 'unavailable'
  | 'timeout'
  | 'rate_limited'
  | 'malformed'
  | 'bad_request'
  | 'internal';

export class DataError extends Error {
  constructor(readonly kind: DataErrorKind, message: string) {
    super(message);
    this.name = 'DataError';
  }
}

/** Any thrown value as a DataError (unknown failures become `internal`). */
export const toDataError = (error: unknown): DataError =>
  error instanceof DataError ? error : new DataError('internal', error instanceof Error ? error.message : String(error));

/** Sentence shown to people for each kind of failure. */
export const describeDataError = (kind: DataErrorKind): string =>
  ({
    network: 'The Pokédex service cannot be reached. Check your connection and try again.',
    unavailable: 'The Pokémon data source is not responding right now. Try again in a moment.',
    timeout: 'The Pokémon data source took too long to answer. Try again in a moment.',
    rate_limited: 'Too many requests right now. Wait a moment, then try again.',
    malformed: 'The Pokémon data source sent data the app could not read.',
    bad_request: 'This request could not be handled.',
    internal: 'Something went wrong while loading this page.'
  })[kind];
