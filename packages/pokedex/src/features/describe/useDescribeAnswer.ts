import { useCallback, useEffect, useRef, useState } from 'react';
import { DESCRIBE, DescribeQuery, DataError, fieldError, graphqlRequest, toDataError } from '@pokedex/core';
import { GRAPHQL_URL } from '../../config';
import { EN, type MessageKey } from '../../i18n';

export type DescribeServerResult = DescribeQuery['describe'];

export type AnswerState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; q: string; result: DescribeServerResult }
  /** message: English; key: the same sentence for t(). */
  | { status: 'error'; message: string; key: MessageKey };

/**
 * The server tier of Describe it, on request: the answer takes a local model
 * a moment, so it runs only when the person asks for it. A new question
 * clears the old answer; leaving the page cancels the request.
 */
const useDescribeAnswer = (q: string) => {
  const [state, setState] = useState<AnswerState>({ status: 'idle' });
  const controller = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    controller.current?.abort();
    setState({ status: 'idle' });
  }, [q]);
  useEffect(() => () => controller.current?.abort(), []);

  const request = useCallback(() => {
    if (!q.trim()) return;
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    setState({ status: 'loading' });
    graphqlRequest(GRAPHQL_URL, DESCRIBE, { q, first: 10 }, { signal: mine.signal })
      .then(({ data, errors }) => {
        if (!data?.describe) throw errors.length ? fieldError(errors[0]) : new DataError('malformed', 'No answer');
        if (!mine.signal.aborted) setState({ status: 'done', q, result: data.describe });
      })
      .catch((error: unknown) => {
        if (mine.signal.aborted) return;
        const key: MessageKey = `error.${toDataError(error).kind}`;
        setState({ status: 'error', key, message: EN.t(key) });
      });
  }, [q]);

  return { state, request };
};

export default useDescribeAnswer;
