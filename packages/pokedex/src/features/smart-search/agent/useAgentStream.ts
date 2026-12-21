import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AGENT_STREAM_START,
  agentStream,
  AgentStreamError,
  agentStreamUrl,
  applyAgentEvent,
  stopAgent,
  toDataError,
  type AgentStreamState,
  type StreamFetch
} from '@pokedex/core';
import { GRAPHQL_URL } from '../../../config';
import { useT, type MessageKey } from '../../../i18n';
import { agentAnnouncement } from './agentModel';

/** The sentence for a failed run; translated when shown, so a language change reaches it. */
const errorKey = (err: unknown): MessageKey => {
  if (err instanceof AgentStreamError) {
    if (err.status === 404) return 'agent.notOffered';
    return err.status === 429 ? 'error.rate_limited' : err.status >= 500 ? 'error.unavailable' : 'error.bad_request';
  }
  // fetch rejects with a TypeError when the server cannot be reached.
  return `error.${err instanceof TypeError ? 'network' : toDataError(err).kind}`;
};

/**
 * Runs the agent for `q` (POST /agent/stream): the plan, each tool call and
 * result, then the answer as it is written. Stop aborts the request and
 * keeps the steps so far. A newer task cancels the older one.
 */
export function useAgentStream(q: string) {
  const t = useT();
  /** The current translator for the running stream, without restarting it on a language change. */
  const words = useRef(t);
  words.current = t;
  const [state, setState] = useState<AgentStreamState | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const current = useRef<AbortController | null>(null);

  useEffect(() => {
    setError(null);
    setAnnouncement('');
    if (!q.trim()) {
      setState(null);
      return undefined;
    }
    const controller = new AbortController();
    current.current = controller;
    let s = AGENT_STREAM_START;
    setState(s);
    const fetchFn = globalThis.fetch.bind(globalThis) as unknown as StreamFetch;
    (async () => {
      try {
        for await (const e of agentStream(agentStreamUrl(GRAPHQL_URL), { q }, fetchFn, controller.signal)) {
          const next = applyAgentEvent(s, e);
          const said = agentAnnouncement(s, next, words.current);
          s = next;
          if (controller.signal.aborted) return;
          setState(s);
          if (said) setAnnouncement(said);
        }
        if (!controller.signal.aborted && s.streaming) setState({ ...s, streaming: false });
      } catch (err) {
        if (controller.signal.aborted) return;
        setState({ ...s, streaming: false });
        setError(errorKey(err));
      }
    })();
    return () => controller.abort();
  }, [q]);

  const stop = useCallback(() => {
    current.current?.abort();
    setState((s) => (s ? stopAgent(s) : s));
    setAnnouncement(words.current('agent.stopped'));
  }, []);

  return { state, error: error && t(error), announcement, stop };
}
