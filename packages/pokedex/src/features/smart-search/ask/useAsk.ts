import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyAskEvent,
  ASK,
  ASK_STREAM_START,
  askStream,
  askStreamUrl,
  AskQuery,
  AskStreamError,
  AskStreamState,
  DataError,
  fieldError,
  graphqlRequest,
  stopAsk,
  toDataError
} from '@pokedex/core';
import { EN, type MessageKey } from '../../../i18n';
import type { DataErrorKind, SearchFilterInput, StreamFetch } from '@pokedex/core';
import { ASK_AVAILABLE, DESKTOP, GRAPHQL_URL } from '../../../config';
import { askLocal } from '../../../desktop/localSearch';

export type AskAnswer = AskQuery['search'];

/** While an answer streams: the model's draft so far, and how the stream ended. */
export interface AskProgress {
  draft: string;
  streaming: boolean;
  replaced: boolean;
  stopped: boolean;
}

export type AskState =
  | { status: 'idle' }
  | { status: 'loading' }
  | ({ status: 'done'; answer: AskAnswer } & Partial<AskProgress>)
  /** message: English; key: the same sentence for t() in the chosen language. */
  | { status: 'error'; message: string; key: MessageKey };

/** The web app streams answers (the API serves them next to /graphql); the desktop app answers in-process. */
export const ASK_STREAMS: boolean = !DESKTOP && Boolean(GRAPHQL_URL);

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
        const key: MessageKey = DESKTOP ? 'ask.desktopFailed' : `error.${toDataError(error).kind}`;
        setState({
          status: 'error',
          key,
          message: EN.t(key)
        });
      });
    return () => controller.abort();
  }, [q, filterKey]);
  return state;
}

const streamErrorKind = (err: unknown): DataErrorKind => {
  if (err instanceof AskStreamError)
    return err.status === 429 ? 'rate_limited' : err.status >= 500 ? 'unavailable' : 'bad_request';
  // fetch rejects with a TypeError when the server cannot be reached.
  if (err instanceof TypeError) return 'network';
  return toDataError(err).kind;
};

const toState = (stream: AskStreamState | null, error: MessageKey | null): AskState => {
  if (error) return { status: 'error', key: error, message: EN.t(error) };
  if (!stream) return { status: 'idle' };
  if (!stream.result) return stream.streaming ? { status: 'loading' } : { status: 'idle' };
  const { draft, streaming, replaced, stopped } = stream;
  return { status: 'done', answer: stream.result, draft, streaming, replaced, stopped };
};

/**
 * Asks with a streamed answer: the matches appear at once, the answer as the
 * model writes it. `stop` aborts the request, which stops the model; the
 * matches stay. A newer question cancels the older one.
 */
export function useAskStream(
  q: string,
  filter: SearchFilterInput | null = null
): { state: AskState; stop: () => void } {
  const [stream, setStream] = useState<AskStreamState | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const current = useRef<AbortController | null>(null);
  const filterKey = JSON.stringify(filter);
  useEffect(() => {
    setError(null);
    if (!q.trim()) {
      setStream(null);
      return undefined;
    }
    const controller = new AbortController();
    current.current = controller;
    setStream(ASK_STREAM_START);
    let s = ASK_STREAM_START;
    const fetchFn = globalThis.fetch.bind(globalThis) as unknown as StreamFetch;
    const request = { q, first: 12, filter: filterKey === 'null' ? null : JSON.parse(filterKey) };
    (async () => {
      try {
        for await (const e of askStream(askStreamUrl(GRAPHQL_URL), request, fetchFn, controller.signal)) {
          s = applyAskEvent(s, e);
          if (!controller.signal.aborted) setStream(s);
        }
        if (!controller.signal.aborted && s.streaming) setStream({ ...s, streaming: false });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (s.result)
          setStream(applyAskEvent(s, { event: 'final', data: { answer: null, answerStatus: 'unavailable' } }));
        else setError(`error.${streamErrorKind(err)}`);
      }
    })();
    return () => controller.abort();
  }, [q, filterKey]);
  const stop = useCallback(() => {
    current.current?.abort();
    setStream((s) => (s ? stopAsk(s) : s));
  }, []);
  return { state: toState(stream, error), stop };
}
