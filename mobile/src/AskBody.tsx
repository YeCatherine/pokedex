import {
  answerProvenance,
  ASK_EXAMPLES,
  type AskResult,
  filterChips,
  type Refine,
} from "@pokedex/core";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  FormaText,
  Skeleton,
} from "@forma/ui/native";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { isCaught } from "./model";
import { useSettings } from "./settingsStore";
import { useStore } from "./store";
import type { AskApi } from "./useAsk";

/**
 * What Ask shows under the question: examples before the first one, a
 * skeleton while searching, the error with Retry, or the streamed answer
 * and its matches. Used by the Ask screen and the Ask mode of Search.
 */
export function AskBody({
  ask,
  onExample,
}: {
  ask: AskApi;
  onExample: (q: string) => void;
}) {
  const { saved, catchToggle } = useStore();
  const { state } = ask;
  return (
    <>
      {state.status === "idle" && (
        <View style={styles.group}>
          <FormaText variant="label">Try</FormaText>
          <View style={styles.chips}>
            {ASK_EXAMPLES.map((example) => (
              <Chip
                key={example}
                label={example}
                onPress={() => onExample(example)}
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
          onRetry={ask.retry}
        />
      )}

      {state.status === "streaming" && state.stream.result && (
        <Results
          result={state.stream.result}
          progress={state.stream}
          onStop={ask.stop}
          refine={ask.refine}
          onEdit={ask.edit}
          caught={(name) => isCaught(saved, name)}
          onCatch={(id, name) => catchToggle({ id, name })}
        />
      )}
    </>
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
  const { nameOf } = useSettings();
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
                    label={`Source: ${nameOf({ name })}`}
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
          const name = nameOf({ id: hit.id, name: hit.name });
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
