import {
  answerProvenance,
  ASK_EXAMPLES,
  askAnnouncement,
  type AskResult,
  filterChips,
  mergeRefine,
  type Refine,
  type StreamFetch,
  toFilterInput,
} from "@pokedex/core";
import { fetch as streamingFetch } from "expo/fetch";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  FormaText,
  Input,
  Skeleton,
} from "@forma/ui/native";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { GRAPHQL_URL, titleCase } from "../src/api";
import { runAskStream, stopped, type StreamedAsk } from "../src/askStream";
import { isCaught } from "../src/model";
import { useStore } from "../src/store";

// expo/fetch streams response bodies; React Native's built-in fetch does not.
const fetchStream = streamingFetch as unknown as StreamFetch;

/**
 * Ask: a question in plain words goes to the search service (through
 * pokedex-api). The screen shows a grounded answer and who wrote it, how
 * the question was understood (each editable part can be removed), the
 * types in the results to narrow by, and the matches. The answer streams:
 * the matches first, then the model's draft, then the checked answer; Stop
 * ends it and keeps the matches. A newer question cancels the older one. Deep link: pokedex://ask?q=fastest+water+creature
 */
export default function Ask() {
  const params = useLocalSearchParams<{ q?: string }>();
  const { saved, catchToggle } = useStore();
  const [text, setText] = useState(params.q ?? "");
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

  const stop = () => {
    latest.current?.abort();
    setState((s) => stopped(s));
    AccessibilityInfo.announceForAccessibility(
      "Answer stopped. The matches are complete.",
    );
  };

  // A deep link with a question asks it straight away.
  useEffect(() => {
    if (params.q?.trim()) void run(params.q.trim(), {});
    return () => latest.current?.abort();
  }, [params.q, run]);

  const submit = (q = text) => {
    const question = q.trim();
    if (!question) return;
    Keyboard.dismiss();
    setText(question);
    // A new question starts from what it says, not from the last one's edits.
    void run(question, {});
  };
  const edit = (change: Refine) => void run(asked, mergeRefine(refine, change));

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.page}
    >
      <FormaText variant="caption">
        Ask in plain words: a type, a stat, a move, how something evolves.
      </FormaText>
      <Input
        label="Ask the Pokédex"
        type="search"
        value={text}
        onChangeText={setText}
        returnKeyType="search"
        onSubmitEditing={() => submit()}
      />
      <Button onPress={() => submit()} disabled={!text.trim()}>
        Ask
      </Button>

      {state.status === "idle" && (
        <View style={styles.group}>
          <FormaText variant="label">Try</FormaText>
          <View style={styles.chips}>
            {ASK_EXAMPLES.map((example) => (
              <Chip
                key={example}
                label={example}
                onPress={() => submit(example)}
              />
            ))}
          </View>
        </View>
      )}

      {state.status === "streaming" && !state.stream.result && (
        <View style={styles.group} accessibilityLabel="Searching" accessible>
          <Skeleton height={96} radius={12} />
          <Skeleton height={56} radius={12} />
          <Skeleton height={56} radius={12} />
        </View>
      )}

      {state.status === "error" && (
        <ErrorState
          title="The search could not answer"
          description={state.message}
          onRetry={() => void run(asked, refine)}
        />
      )}

      {state.status === "streaming" && state.stream.result && (
        <Results
          result={state.stream.result}
          progress={state.stream}
          onStop={stop}
          refine={refine}
          onEdit={edit}
          caught={(name) => isCaught(saved, name)}
          onCatch={(id, name) => catchToggle({ id, name })}
        />
      )}
    </ScrollView>
  );
}

function Results({
  result,
  progress,
  onStop,
  refine,
  onEdit,
  caught,
  onCatch,
}: {
  result: AskResult;
  progress: { draft: string; streaming: boolean; replaced: boolean; stopped: boolean };
  onStop: () => void;
  refine: Refine;
  onEdit: (change: Refine) => void;
  caught: (name: string) => boolean;
  onCatch: (id: number, name: string) => void;
}) {
  const chips = filterChips(result.filter);
  const types = refine.types ?? result.filter.types;
  const toggleType = (type: string) =>
    onEdit({
      types: types.includes(type)
        ? types.filter((t) => t !== type)
        : [...types, type].slice(-2),
    });

  return (
    <View style={styles.group}>
      {progress.streaming && (
        <Card>
          <View style={styles.card} accessibilityState={{ busy: true }}>
            <FormaText variant="heading" accessibilityRole="header">
              Answer
            </FormaText>
            <FormaText>{progress.draft || "Writing the answer…"}</FormaText>
            <FormaText variant="caption">
              Draft. It is checked against the catalogue when it is finished.
            </FormaText>
            <Button variant="secondary" size="sm" onPress={onStop}>
              Stop
            </Button>
          </View>
        </Card>
      )}
      {progress.stopped && (
        <FormaText variant="caption">
          Answer stopped. The matches below are complete.
        </FormaText>
      )}
      {progress.replaced && (
        <FormaText variant="caption">
          The model's draft did not match the catalogue, so this answer is built
          from the catalogue facts.
        </FormaText>
      )}
      {!progress.streaming &&
        !progress.stopped &&
        result.answerStatus === "unavailable" && (
          <FormaText variant="caption">
            The answer could not be written this time. The matches below are
            complete.
          </FormaText>
        )}
      {!progress.streaming && result.answer && (
        <Card>
          <View style={styles.card}>
            <FormaText variant="heading" accessibilityRole="header">
              Answer
            </FormaText>
            <FormaText>{result.answer.text}</FormaText>
            <FormaText variant="caption">
              {answerProvenance(result.answer, result.answerStatus)}
            </FormaText>
            {result.answer.cited.length > 0 && (
              <View style={styles.chips}>
                {result.answer.cited.map((name) => (
                  <Chip
                    key={name}
                    label={`Source: ${titleCase(name)}`}
                    onPress={() => router.push(`/pokemon/${name}`)}
                  />
                ))}
              </View>
            )}
          </View>
        </Card>
      )}

      {chips.length > 0 && (
        <View style={styles.group}>
          <FormaText variant="label" accessibilityRole="header">
            Understood as
          </FormaText>
          <View style={styles.chips}>
            {chips.map((chip) => (
              <Chip
                key={chip.label}
                label={chip.label}
                onRemove={chip.remove ? () => onEdit(chip.remove!) : undefined}
              />
            ))}
          </View>
        </View>
      )}

      {result.facets.length > 0 && (
        <View style={styles.group}>
          <FormaText variant="label" accessibilityRole="header">
            Narrow by type
          </FormaText>
          <View style={styles.chips}>
            {result.facets.map((facet) => (
              <Chip
                key={facet.type}
                label={`${facet.type} (${facet.count})`}
                selected={types.includes(facet.type)}
                onPress={() => toggleType(facet.type)}
              />
            ))}
          </View>
        </View>
      )}

      <FormaText variant="label" accessibilityRole="header">
        {result.hits.length === 1 ? "1 match" : `${result.hits.length} matches`}
      </FormaText>
      {result.hits.length === 0 ? (
        <EmptyState
          title="Nothing matches"
          description="Remove a part of “Understood as” or ask another way."
          headingLevel={2}
        />
      ) : (
        result.hits.map((hit) => {
          const name = titleCase(hit.name);
          const isCaughtNow = caught(hit.name);
          return (
            <Card key={hit.name}>
              <View style={styles.hit}>
                <View style={styles.hitText}>
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => router.push(`/pokemon/${hit.name}`)}
                    accessibilityHint="Opens the details"
                  >
                    {name}
                  </Button>
                  <FormaText variant="caption">{hit.why.join(" · ")}</FormaText>
                </View>
                {hit.id != null && (
                  <Button
                    variant={isCaughtNow ? "secondary" : "primary"}
                    size="sm"
                    onPress={() => onCatch(hit.id as number, hit.name)}
                  >
                    {`${isCaughtNow ? "Release" : "Catch"} ${name}`}
                  </Button>
                )}
              </View>
            </Card>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  group: { gap: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: { gap: 8 },
  hit: { flexDirection: "row", alignItems: "center", gap: 8 },
  hitText: { flex: 1, gap: 2, alignItems: "flex-start" },
});
