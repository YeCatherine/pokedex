import { useEffect, useState } from 'react';
import { ASK, AskQuery, DataError, describeDataError, fieldError, graphqlRequest, toDataError } from '@pokedex/core';
import { GRAPHQL_URL } from '../config';

export type AskAnswer = AskQuery['search'];

export type AskState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; answer: AskAnswer }
  | { status: 'error'; message: string };

/** Asks the search service (through pokedex-api) about `q`; a newer question cancels the older one. */
export default function useAsk(q: string): AskState {
  const [state, setState] = useState<AskState>({ status: 'idle' });
  useEffect(() => {
    if (!q.trim() || !GRAPHQL_URL) {
      setState({ status: 'idle' });
      return undefined;
    }
    const controller = new AbortController();
    setState({ status: 'loading' });
    graphqlRequest(GRAPHQL_URL, ASK, { q, first: 12 }, { signal: controller.signal })
      .then(({ data, errors }) => {
        if (!data?.search) throw errors.length ? fieldError(errors[0]) : new DataError('malformed', 'No answer');
        setState({ status: 'done', answer: data.search });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: describeDataError(toDataError(error).kind) });
      });
    return () => controller.abort();
  }, [q]);
  return state;
}
