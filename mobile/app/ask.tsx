import {
  answerProvenance,
  ASK,
  ASK_EXAMPLES,
  askAnnouncement,
  type AskResult,
  describeDataError,
  fieldError,
  filterChips,
  graphqlRequest,
  mergeRefine,
  type Refine,
  toDataError,
  toFilterInput,
} from "@pokedex/core";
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
import { isCaught } from "../src/model";
import { useStore } from "../src/store";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; result: AskResult }
  | { status: "error"; message: string };

/**
 * Ask: a question in plain words goes to the search service (through
 * pokedex-api). The screen shows a grounded answer and who wrote it, how
 * the question was understood (each editable part can be removed), the
 * types in the results to narrow by, and the matches. A newer question
 * cancels the older one. Deep link: pokedex://ask?q=fastest+water+creature
 */
export default function Ask() {
  const params = useLocalSearchParams<{ q?: string }>();
  const { saved, catchToggle } = useStore();
  const [text, setText] = useState(params.q ?? "");
  const [asked, setAsked] = useState("");
  const [refine, setRefine] = useState<Refine>({});
  const [state, setState] = useState<State>({ status: "idle" });
  const latest = useRef<AbortController | null>(null);

  const run = useCallback(async (q: string, edits: Refine) => {
    latest.current?.abort();
    const controller = new AbortController();
    latest.current = controller;
    setAsked(q);
    setRefine(edits);
    setState({ status: "loading" });
    try {
      const { data, errors } = await graphqlRequest(
        GRAPHQL_URL,
        ASK,
        { q, first: 12, filter: toFilterInput(edits), answer: true },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (!data?.search)
        throw fieldError(errors[0] ?? { message: "No answer" });
      setState({ status: "done", result: data.search });
      AccessibilityInfo.announceForAccessibility(askAnnouncement(data.search));
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = describeDataError(toDataError(error).kind);
      setState({ status: "error", message });
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, []);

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

      {state.status === "loading" && (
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

      {state.status === "done" && (
        <Results
          result={state.result}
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
  refine,
  onEdit,
  caught,
  onCatch,
}: {
  result: AskResult;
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
      {result.answer && (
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
