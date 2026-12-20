import type { AskAnswer, AskResult } from './ask';

/**
 * Streamed answers (POST /search/stream on pokedex-api): the search result
 * first, then the draft answer as the model writes it, then the checked
 * answer. Platform-free: the web app passes the browser's fetch, the Expo
 * app expo/fetch.
 */
export type AskStreamEvent =
  | { event: 'hits'; data: AskResult }
  | { event: 'delta'; data: { text: string } }
  | { event: 'final'; data: { answer: AskAnswer | null; answerStatus: string } };

export interface AskStreamState {
  result: AskResult | null;
  /** The model's text so far; replaced by the checked answer at the end. */
  draft: string;
  streaming: boolean;
  /** The model's draft did not pass the check and the catalogue facts are shown instead. */
  replaced: boolean;
  stopped: boolean;
}

export const ASK_STREAM_START: AskStreamState = {
  result: null,
  draft: '',
  streaming: true,
  replaced: false,
  stopped: false
};

export function applyAskEvent(state: AskStreamState, e: AskStreamEvent): AskStreamState {
  switch (e.event) {
    case 'hits':
      return { ...state, result: e.data };
    case 'delta':
      return { ...state, draft: state.draft + e.data.text };
    case 'final': {
      if (!state.result) return { ...state, streaming: false };
      const replaced = state.draft.length > 0 && e.data.answer?.source !== 'model';
      return {
        ...state,
        result: { ...state.result, answer: e.data.answer, answerStatus: e.data.answerStatus },
        draft: '',
        streaming: false,
        replaced
      };
    }
  }
}

/** The person pressed Stop: keep the hits, drop the unfinished draft. */
export const stopAsk = (state: AskStreamState): AskStreamState =>
  state.streaming ? { ...state, draft: '', streaming: false, stopped: true } : state;

/** pokedex-api serves the stream next to /graphql. */
export const askStreamUrl = (graphqlUrl: string): string => graphqlUrl.replace(/\/graphql\/?$/, '') + '/search/stream';

interface StreamBody {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> };
}
export type StreamFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }
) => Promise<{ ok: boolean; status: number; body: StreamBody | null }>;

/** Server-sent events: `event:` and `data:` lines, a blank line ends each. */
export async function* readServerEvents(body: StreamBody): AsyncGenerator<{ event: string; data: unknown }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let event = 'message';
        const data: string[] = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        }
        if (data.length) yield { event, data: JSON.parse(data.join('\n')) };
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export class AskStreamError extends Error {
  constructor(readonly status: number) {
    super(`Search answered ${status}`);
  }
}

export async function* askStream(
  url: string,
  request: { q: string; first?: number; filter?: unknown },
  fetchFn: StreamFetch,
  signal?: AbortSignal
): AsyncGenerator<AskStreamEvent> {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(request),
    signal
  });
  if (!res.ok || !res.body) throw new AskStreamError(res.status);
  for await (const e of readServerEvents(res.body)) {
    if (e.event === 'hits' || e.event === 'delta' || e.event === 'final') yield e as AskStreamEvent;
  }
}
