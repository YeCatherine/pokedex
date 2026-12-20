import { useCallback, useEffect, useRef, useState } from 'react';
import { applyAskEvent, ASK_STREAM_START, askStream, AskStreamError, describeDataError, stopAsk } from '@pokedex/core';
import type { AskStreamState, StreamFetch } from '@pokedex/core';
import { catalogueStreamUrl, GONE } from './api';
import type { CatalogueSearch } from './types';

export type CatalogueAskState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; result: CatalogueSearch; draft: string; streaming: boolean; replaced: boolean; stopped: boolean }
  | { status: 'error'; message: string };

const message = (err: unknown): string => {
  if (err instanceof AskStreamError) {
    if (err.status === 404) return GONE;
    return describeDataError(err.status === 429 ? 'rate_limited' : err.status >= 500 ? 'unavailable' : 'bad_request');
  }
  return describeDataError(err instanceof TypeError ? 'network' : 'unavailable');
};

/**
 * Asks an uploaded catalogue, streamed: the matches at once, the answer as
 * the model writes it, then the checked answer. The event reader, reducer
 * and Stop are the Ask page's own (@pokedex/core askStream); they only touch
 * the answer fields, so they carry a catalogue result just as well.
 */
export function useCatalogueAsk(base: string, id: string, q: string): { state: CatalogueAskState; stop: () => void } {
  const [stream, setStream] = useState<AskStreamState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  useEffect(() => {
    setError(null);
    if (!id || !q.trim()) {
      setStream(null);
      return undefined;
    }
    const controller = new AbortController();
    current.current = controller;
    let s = ASK_STREAM_START;
    setStream(s);
    const fetchFn = globalThis.fetch.bind(globalThis) as unknown as StreamFetch;
    (async () => {
      try {
        for await (const e of askStream(catalogueStreamUrl(base, id), { q, first: 10 }, fetchFn, controller.signal)) {
          s = applyAskEvent(s, e);
          if (!controller.signal.aborted) setStream(s);
        }
        if (!controller.signal.aborted && s.streaming) setStream({ ...s, streaming: false });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (s.result)
          setStream(applyAskEvent(s, { event: 'final', data: { answer: null, answerStatus: 'unavailable' } }));
        else setError(message(err));
      }
    })();
    return () => controller.abort();
  }, [base, id, q]);
  const stop = useCallback(() => {
    current.current?.abort();
    setStream((s) => (s ? stopAsk(s) : s));
  }, []);
  let state: CatalogueAskState;
  if (error) state = { status: 'error', message: error };
  else if (!stream) state = { status: 'idle' };
  else if (!stream.result) state = stream.streaming ? { status: 'loading' } : { status: 'idle' };
  else {
    const { draft, streaming, replaced, stopped } = stream;
    state = {
      status: 'done',
      result: stream.result as unknown as CatalogueSearch,
      draft,
      streaming,
      replaced,
      stopped
    };
  }
  return { state, stop };
}
