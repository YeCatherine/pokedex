import {
  askAnnouncement,
  mergeRefine,
  type Refine,
  type StreamFetch,
  toFilterInput,
} from "@pokedex/core";
import { fetch as streamingFetch } from "expo/fetch";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { GRAPHQL_URL } from "./api";
import { runAskStream, stopped, type StreamedAsk } from "./askStream";

// expo/fetch streams response bodies; React Native's built-in fetch does not.
const fetchStream = streamingFetch as unknown as StreamFetch;

/**
 * Ask's state, shared by the Ask screen and the Ask mode of Search: the
 * streamed answer, how the question was understood and the edits to it. A
 * newer question cancels the older one; leaving the screen cancels it too.
 */
export function useAsk() {
  const [asked, setAsked] = useState("");
  const [refine, setRefine] = useState<Refine>({});
  const [state, setState] = useState<StreamedAsk>({ status: "idle" });
  const latest = useRef<AbortController | null>(null);

  const run = useCallback(async (q: string, edits: Refine) => {
    latest.current?.abort();
    const controller = new AbortController();
    latest.current = controller;
    setAsked(q);
    setRefine(edits);
    let announcedHits = false;
    await runAskStream(
      GRAPHQL_URL,
      { q, first: 12, filter: toFilterInput(edits) },
      fetchStream,
      controller.signal,
      (next) => {
        setState(next);
        // Speak twice: when the matches arrive and when the answer is done,
        // not on every word of the draft.
        if (next.status === "error") {
          AccessibilityInfo.announceForAccessibility(next.message);
        } else if (next.status === "streaming" && next.stream.result) {
          const result = next.stream.result;
          if (!announcedHits) {
            announcedHits = true;
            AccessibilityInfo.announceForAccessibility(
              askAnnouncement({ ...result, answer: null }),
            );
          }
          if (!next.stream.streaming && result.answer)
            AccessibilityInfo.announceForAccessibility(
              `Answer: ${result.answer.text}`,
            );
        }
      },
    );
  }, []);

  useEffect(() => () => latest.current?.abort(), []);

  const stop = useCallback(() => {
    latest.current?.abort();
    setState((s) => stopped(s));
    AccessibilityInfo.announceForAccessibility(
      "Answer stopped. The matches are complete.",
    );
  }, []);

  /** A new question starts from what it says, not from the last one's edits. */
  const ask = useCallback((q: string) => void run(q, {}), [run]);
  const edit = useCallback(
    (change: Refine) => void run(asked, mergeRefine(refine, change)),
    [run, asked, refine],
  );
  const retry = useCallback(() => void run(asked, refine), [run, asked, refine]);

  return { state, asked, refine, ask, edit, retry, stop };
}

export type AskApi = ReturnType<typeof useAsk>;
