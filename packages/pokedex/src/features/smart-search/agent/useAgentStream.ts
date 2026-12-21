import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AGENT_STREAM_START,
  agentStream,
  AgentStreamError,
  agentStreamUrl,
  applyAgentEvent,
  describeDataError,
  stopAgent,
  toDataError,
  type AgentStreamState,
  type StreamFetch
} from '@pokedex/core';
import { GRAPHQL_URL } from '../../../config';
import { agentAnnouncement } from './agentModel';

const errorMessage = (err: unknown): string => {
  if (err instanceof AgentStreamError) {
    if (err.status === 404) return 'This Pokédex service does not offer the agent yet. Ask and Find still work.';
    return describeDataError(err.status === 429 ? 'rate_limited' : err.status >= 500 ? 'unavailable' : 'bad_request');
  }
  // fetch rejects with a TypeError when the server cannot be reached.
  return describeDataError(err instanceof TypeError ? 'network' : toDataError(err).kind);
};

/**
 * Runs the agent for `q` (POST /agent/stream): the plan, each tool call and
 * result, then the answer as it is written. Stop aborts the request and
 * keeps the steps so far. A newer task cancels the older one.
 */
export function useAgentStream(q: string) {
  const [state, setState] = useState<AgentStreamState | null>(null);
  const [error, setError] = useState<string | null>(null);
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
          const said = agentAnnouncement(s, next);
          s = next;
          if (controller.signal.aborted) return;
          setState(s);
          if (said) setAnnouncement(said);
        }
        if (!controller.signal.aborted && s.streaming) setState({ ...s, streaming: false });
      } catch (err) {
        if (controller.signal.aborted) return;
        setState({ ...s, streaming: false });
        setError(errorMessage(err));
      }
    })();
    return () => controller.abort();
  }, [q]);

  const stop = useCallback(() => {
    current.current?.abort();
    setState((s) => (s ? stopAgent(s) : s));
    setAnnouncement('Agent stopped.');
  }, []);

  return { state, error, announcement, stop };
}
