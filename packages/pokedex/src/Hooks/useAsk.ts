import { useEffect, useState } from 'react';
import { ASK, AskQuery, DataError, describeDataError, fieldError, graphqlRequest, toDataError } from '@pokedex/core';
import type { SearchFilterInput } from '@pokedex/core';
import { ASK_AVAILABLE, DESKTOP, GRAPHQL_URL } from '../config';
import { askLocal } from '../desktop/localSearch';

export type AskAnswer = AskQuery['search'];

export type AskState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; answer: AskAnswer }
  | { status: 'error'; message: string };

/**
 * Asks about `q`: the search service through pokedex-api on the web, the engine
 * built into the app on desktop. `filter` carries the person's edits to the
 * understood filter; on the web the service also writes a grounded answer.
 * A newer question cancels the older one.
 */
export default function useAsk(q: string, filter: SearchFilterInput | null = null): AskState {
  const [state, setState] = useState<AskState>({ status: 'idle' });
  const filterKey = JSON.stringify(filter);
  useEffect(() => {
    if (!q.trim() || !ASK_AVAILABLE) {
      setState({ status: 'idle' });
      return undefined;
    }
    const controller = new AbortController();
    setState({ status: 'loading' });
    const variables = { q, first: 12, filter: filterKey === 'null' ? null : JSON.parse(filterKey), answer: true };
    const answer: Promise<AskAnswer> = DESKTOP
      ? askLocal(q, 12)
      : graphqlRequest(GRAPHQL_URL, ASK, variables, { signal: controller.signal }).then(({ data, errors }) => {
          if (!data?.search) throw errors.length ? fieldError(errors[0]) : new DataError('malformed', 'No answer');
          return data.search;
        });
    answer
      .then((result) => {
        if (!controller.signal.aborted) setState({ status: 'done', answer: result });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: 'error',
          message: DESKTOP ? 'Search failed in the app.' : describeDataError(toDataError(error).kind)
        });
      });
    return () => controller.abort();
  }, [q, filterKey]);
  return state;
}
