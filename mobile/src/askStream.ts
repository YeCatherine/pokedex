import {
  applyAskEvent,
  ASK_STREAM_START,
  askStream,
  askStreamUrl,
  AskStreamError,
  type AskStreamState,
  type DataErrorKind,
  describeDataError,
  type SearchFilterInput,
  stopAsk,
  type StreamFetch,
  toDataError,
} from "@pokedex/core";

export type { AskStreamState };

/** What the Ask screen shows: nothing yet, the stream so far, or an error. */
export type StreamedAsk =
  | { status: "idle" }
  | { status: "streaming"; stream: AskStreamState }
  | { status: "error"; message: string };

const kindOf = (error: unknown): DataErrorKind => {
  if (error instanceof AskStreamError)
    return error.status === 429
      ? "rate_limited"
      : error.status >= 500
        ? "unavailable"
        : "bad_request";
  if (error instanceof TypeError) return "network";
  return toDataError(error).kind;
};

/**
 * Asks pokedex-api for a streamed answer and reports every step to
 * `onChange`: the matches, the draft as the model writes it, the checked
 * answer. Aborting `signal` stops the request (and with it the model).
 * The fetch is passed in: the app uses expo/fetch, which streams bodies.
 */
export async function runAskStream(
  graphqlUrl: string,
  request: { q: string; first: number; filter: SearchFilterInput | null },
  fetchFn: StreamFetch,
  signal: AbortSignal,
  onChange: (state: StreamedAsk) => void,
): Promise<void> {
  let s = ASK_STREAM_START;
  onChange({ status: "streaming", stream: s });
  try {
    for await (const event of askStream(
      askStreamUrl(graphqlUrl),
      request,
      fetchFn,
      signal,
    )) {
      s = applyAskEvent(s, event);
      if (!signal.aborted) onChange({ status: "streaming", stream: s });
    }
    if (!signal.aborted && s.streaming)
      onChange({ status: "streaming", stream: { ...s, streaming: false } });
  } catch (error) {
    if (signal.aborted) return;
    if (s.result)
      onChange({
        status: "streaming",
        stream: applyAskEvent(s, {
          event: "final",
          data: { answer: null, answerStatus: "unavailable" },
        }),
      });
    else onChange({ status: "error", message: describeDataError(kindOf(error)) });
  }
}

/** Stop pressed: keep the matches, drop the unfinished draft. */
export const stopped = (state: StreamedAsk): StreamedAsk =>
  state.status === "streaming"
    ? { status: "streaming", stream: stopAsk(state.stream) }
    : state;
