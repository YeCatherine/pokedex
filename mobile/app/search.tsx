import {
  AGENT_STREAM_START,
  agentStream,
  agentStreamUrl,
  applyAgentEvent,
  ASK,
  exploreSearch,
  DESCRIBE,
  graphqlRequest,
  stopAgent,
  type AgentStreamState,
  type DescribeQuery,
  type ExploreEntry,
  type StreamFetch,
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
  Tabs,
} from "@forma/ui/native";
import { fetch as streamingFetch } from "expo/fetch";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { agentAnnouncement, agentAnswerText } from "../src/agent";
import { GRAPHQL_URL } from "../src/api";
import { AskBody } from "../src/AskBody";
import { CreatureImage } from "../src/CreatureImage";
import { findLocal, mergeFind, type FindHit } from "../src/find";
import { searchOnDevice } from "../src/nativeSearch";
import { NativeSearch } from "../src/nativeSearchModule";
import { useSettings } from "../src/settingsStore";
import { useStore } from "../src/store";
import { useAsk } from "../src/useAsk";
import { loadVisualIndex } from "../src/visualIndex";

type Mode = "find" | "ask" | "describe" | "agent";

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "find", label: "Find", hint: "A name, a type or a few words. Works offline." },
  { id: "ask", label: "Ask", hint: "A question in plain words: a type, a stat, a move." },
  { id: "describe", label: "Describe", hint: "Describe how it looks: colour, shape, size." },
  { id: "agent", label: "Agent", hint: "The agent answers in steps you can follow." },
];
const DESCRIBE_EXAMPLES = ["small blue fish", "red lizard with a flame", "green cat in a forest"];
const SERVER_FIND_DELAY_MS = 400;
const DEVICE_MATCHES = 12;

/**
 * Search: one field, four ways to use it. Find ranks names on the device
 * as you type (@pokedex/core's exploreSearch, plus names in the chosen
 * language), then the on-device search's matches (the Rust module, or
 * JavaScript without it), and adds the search service's; Ask streams a grounded
 * answer; Describe finds by looks; Agent answers in steps you can follow.
 * Deep link: pokedex://search?mode=ask&q=fastest+water+creature
 */
export default function Search() {
  const params = useLocalSearchParams<{ q?: string; mode?: string }>();
  const initialMode = MODES.some((m) => m.id === params.mode)
    ? (params.mode as Mode)
    : "find";
  const [mode, setMode] = useState<Mode>(initialMode);
  const [text, setText] = useState(params.q ?? "");
  const ask = useAsk();
  const describe = useDescribe();
  const agent = useAgent();
  const ran = useRef<Record<Mode, string>>({ find: "", ask: "", describe: "", agent: "" });

  const runMode = (m: Mode, q: string) => {
    const query = q.trim();
    if (!query || m === "find" || ran.current[m] === query) return;
    ran.current[m] = query;
    if (m === "ask") ask.ask(query);
    if (m === "describe") describe.run(query);
    if (m === "agent") agent.run(query);
  };

  // A deep link with a question runs it in its mode straight away; a new
  // link while Search is open replaces the mode and the question.
  const link = `${params.mode ?? ""}|${params.q ?? ""}`;
  const handledLink = useRef<string | null>(null);
  const runLatest = useRef(runMode);
  runLatest.current = runMode;
  useEffect(() => {
    if (handledLink.current === link) return;
    const opening = handledLink.current === null;
    handledLink.current = link;
    if (!opening) {
      setMode(initialMode);
      setText(params.q ?? "");
    }
    if (params.q?.trim()) runLatest.current(initialMode, params.q);
  }, [link, params.q, initialMode]);

  const submit = (q = text) => {
    if (!q.trim()) return;
    Keyboard.dismiss();
    setText(q);
    ran.current[mode] = "";
    runMode(mode, q);
  };

  const current = MODES.find((m) => m.id === mode) ?? MODES[0];

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.page}
    >
      <Input
        label="Search the Pokédex"
        type="search"
        value={text}
        onChangeText={setText}
        hint={current.hint}
        returnKeyType="search"
        autoFocus={!params.q}
        onSubmitEditing={() => submit()}
      />
      <Tabs
        label="Search mode"
        items={MODES.map((m) => ({ id: m.id, label: m.label }))}
        value={mode}
        onValueChange={(id) => {
          const next = id as Mode;
          setMode(next);
          // The question typed in one mode is asked in the next one too.
          runMode(next, text);
        }}
      >
        {(selected) => (
          <View style={styles.panel}>
            {selected === "find" && <FindPanel query={text} />}
            {selected === "ask" && (
              <>
                {text.trim() !== "" && ran.current.ask !== text.trim() && (
                  <Button onPress={() => submit()}>Ask</Button>
                )}
                <AskBody ask={ask} onExample={submit} />
              </>
            )}
            {selected === "describe" && (
              <DescribePanel
                state={describe.state}
                onExample={submit}
                onRetry={() => submit()}
                canRun={text.trim() !== "" && ran.current.describe !== text.trim()}
                onRun={() => submit()}
              />
            )}
            {selected === "agent" && (
              <AgentPanel
                state={agent.state}
                error={agent.error}
                onStop={agent.stop}
                canRun={text.trim() !== "" && ran.current.agent !== text.trim()}
                onRun={() => submit()}
              />
            )}
          </View>
        )}
      </Tabs>
    </ScrollView>
  );
}

/** Find: names and matches on the device at once, the service's after a pause. */
function FindPanel({ query }: { query: string }) {
  const { saved } = useStore();
  const { settings, nameOf } = useSettings();
  const catalog = saved.catalog?.entries;
  const [server, setServer] = useState<{ q: string; hits: { id?: number | null; name: string; why: string[] }[] }>({ q: "", hits: [] });
  const [serverDown, setServerDown] = useState(false);
  const [index, setIndex] = useState<ExploreEntry[]>([]);
  const q = query.trim();

  // Both device searches get ready before the first key.
  useEffect(() => {
    NativeSearch.load();
    loadVisualIndex().then(setIndex, () => setIndex([]));
  }, []);

  // The shared ranking (names, prefixes, typos, "#25"), then names in the
  // chosen language, which the shared ranking does not know.
  const local = useMemo(() => {
    if (!q) return [];
    const found = exploreSearch(catalog ?? [], q);
    const device = found.ranked || /^#?\d+$/.test(q) ? found.results : [];
    const localized =
      settings.language === "en" ? [] : findLocal(catalog ?? [], q, nameOf);
    const matches = searchOnDevice(NativeSearch, () => index, q, DEVICE_MATCHES, catalog).hits;
    return [...device, ...localized, ...matches];
  }, [catalog, index, q, nameOf, settings.language]);

  useEffect(() => {
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      graphqlRequest(GRAPHQL_URL, ASK, { q, first: 12, filter: null, answer: false }, { signal: controller.signal })
        .then(({ data }) => {
          setServer({ q, hits: data?.search?.hits ?? [] });
          setServerDown(!data?.search);
        })
        .catch(() => {
          if (!controller.signal.aborted) setServerDown(true);
        });
    }, SERVER_FIND_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  const hits = mergeFind(local, server.q === q ? server.hits : []);

  // One announcement when the list settles, not on every key.
  useEffect(() => {
    if (!q) return;
    const timer = setTimeout(
      () =>
        AccessibilityInfo.announceForAccessibility(
          hits.length === 1 ? "1 result" : `${hits.length} results`,
        ),
      900,
    );
    return () => clearTimeout(timer);
  }, [q, hits.length]);

  if (!q)
    return (
      <EmptyState
        title="Find a creature"
        description="Type a name, in any of the app's languages, or a type like water."
        headingLevel={2}
      />
    );

  return (
    <View style={styles.group}>
      <FormaText variant="caption" accessibilityLiveRegion="polite">
        {hits.length === 1 ? "1 result" : `${hits.length} results`}
        {serverDown ? " · the search service cannot be reached, showing matches from this device" : ""}
      </FormaText>
      {hits.length === 0 ? (
        <EmptyState
          title="Nothing matches"
          description="Try Ask or Describe for questions and looks."
          headingLevel={2}
        />
      ) : (
        hits.map((hit) => <FindRow key={hit.name} hit={hit} />)
      )}
    </View>
  );
}

function FindRow({ hit }: { hit: FindHit }) {
  const { nameOf } = useSettings();
  const name = nameOf(hit);
  const detail = [
    hit.id != null ? `#${String(hit.id).padStart(3, "0")}` : null,
    hit.why.join(" · ") || (hit.source === "server" ? "From the search service" : null),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}${detail ? `, ${detail}` : ""}`}
      accessibilityHint="Opens the details"
      onPress={() => router.push(`/pokemon/${hit.name}`)}
      style={styles.row}
    >
      {hit.id != null && (
        <CreatureImage id={hit.id} name={hit.name} size={44} variant="small" />
      )}
      <View style={styles.rowText}>
        <FormaText variant="label">{name}</FormaText>
        {detail !== "" && <FormaText variant="caption">{detail}</FormaText>}
      </View>
    </Pressable>
  );
}

type DescribeResult = DescribeQuery["describe"];
type DescribeState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; result: NonNullable<DescribeResult> };

function useDescribe() {
  const [state, setState] = useState<DescribeState>({ status: "idle" });
  const latest = useRef<AbortController | null>(null);
  useEffect(() => () => latest.current?.abort(), []);
  const run = (q: string) => {
    latest.current?.abort();
    const controller = new AbortController();
    latest.current = controller;
    setState({ status: "loading" });
    graphqlRequest(GRAPHQL_URL, DESCRIBE, { q, first: 12 }, { signal: controller.signal })
      .then(({ data, errors }) => {
        if (controller.signal.aborted) return;
        if (!data?.describe) throw new Error(errors[0]?.message ?? "no answer");
        setState({ status: "done", result: data.describe });
        const n = data.describe.hits.length;
        AccessibilityInfo.announceForAccessibility(
          n === 1 ? "1 creature looks like that." : `${n} creatures look like that.`,
        );
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const message = "Describe cannot be reached. Try again.";
        setState({ status: "error", message });
        AccessibilityInfo.announceForAccessibility(message);
      });
  };
  return { state, run };
}

function DescribePanel({
  state,
  onExample,
  onRetry,
  canRun,
  onRun,
}: {
  state: DescribeState;
  onExample: (q: string) => void;
  onRetry: () => void;
  canRun: boolean;
  onRun: () => void;
}) {
  return (
    <View style={styles.group}>
      {canRun && <Button onPress={onRun}>Describe</Button>}
      {state.status === "idle" && (
        <View style={styles.group}>
          <FormaText variant="label">Try</FormaText>
          <View style={styles.chips}>
            {DESCRIBE_EXAMPLES.map((e) => (
              <Chip key={e} label={e} onPress={() => onExample(e)} />
            ))}
          </View>
        </View>
      )}
      {state.status === "loading" && (
        <View style={styles.group} accessible accessibilityLabel="Searching by looks">
          <Skeleton height={80} radius={12} />
          <Skeleton height={56} radius={12} />
        </View>
      )}
      {state.status === "error" && (
        <ErrorState title="Describe could not answer" description={state.message} onRetry={onRetry} />
      )}
      {state.status === "done" && (
        <>
          {state.result.answer && (
            <Card>
              <View style={styles.group}>
                <FormaText variant="heading" accessibilityRole="header">
                  Answer
                </FormaText>
                <FormaText>{state.result.answer.text}</FormaText>
                <FormaText variant="caption">
                  {state.result.answer.model ? `Written by ${state.result.answer.model}` : "Built from the catalogue"}
                </FormaText>
              </View>
            </Card>
          )}
          <FormaText variant="label" accessibilityRole="header">
            {state.result.hits.length === 1 ? "1 match" : `${state.result.hits.length} matches`}
          </FormaText>
          {state.result.hits.length === 0 ? (
            <EmptyState title="Nothing looks like that" description="Try a colour, a shape or a size." headingLevel={2} />
          ) : (
            state.result.hits.map((hit) => (
              <FindRow
                key={hit.name}
                hit={{ id: hit.id ?? null, name: hit.name, why: [hit.description ?? ""].filter(Boolean), source: "server" }}
              />
            ))
          )}
        </>
      )}
    </View>
  );
}

const fetchStream = streamingFetch as unknown as StreamFetch;

function useAgent() {
  const [state, setState] = useState<AgentStreamState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<AbortController | null>(null);
  useEffect(() => () => latest.current?.abort(), []);
  const run = async (q: string) => {
    latest.current?.abort();
    const controller = new AbortController();
    latest.current = controller;
    setError(null);
    let s = AGENT_STREAM_START;
    setState(s);
    try {
      for await (const event of agentStream(
        agentStreamUrl(GRAPHQL_URL),
        { q },
        fetchStream,
        controller.signal,
      )) {
        const next = applyAgentEvent(s, event);
        const said = agentAnnouncement(s, next);
        if (said) AccessibilityInfo.announceForAccessibility(said);
        s = next;
        if (!controller.signal.aborted) setState(s);
      }
      if (!controller.signal.aborted && s.streaming)
        setState({ ...s, streaming: false });
    } catch {
      if (controller.signal.aborted) return;
      setState(null);
      setError("The agent cannot be reached. Try again.");
      AccessibilityInfo.announceForAccessibility("The agent cannot be reached.");
    }
  };
  const stop = () => {
    latest.current?.abort();
    setState((s) => (s ? stopAgent(s) : s));
    AccessibilityInfo.announceForAccessibility("Agent stopped. The steps so far are kept.");
  };
  return { state, error, run, stop };
}

const STEP_STATUS = {
  running: "Working…",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
} as const;

function AgentPanel({
  state,
  error,
  onStop,
  canRun,
  onRun,
}: {
  state: AgentStreamState | null;
  error: string | null;
  onStop: () => void;
  canRun: boolean;
  onRun: () => void;
}) {
  const { nameOf } = useSettings();
  const cited = state?.final?.answer?.cited ?? [];
  return (
    <View style={styles.group}>
      {canRun && <Button onPress={onRun}>Run the agent</Button>}
      {!state && !error && (
        <EmptyState
          title="Ask the agent"
          description="It plans, looks things up in the catalogue step by step, and shows each step."
          headingLevel={2}
        />
      )}
      {error && <ErrorState title="The agent could not answer" description={error} onRetry={onRun} />}
      {state && (
        <>
          {state.plan && state.plan.steps.length > 0 && (
            <Card>
              <View style={styles.group}>
                <FormaText variant="label" accessibilityRole="header">Plan</FormaText>
                {state.plan.steps.map((p, i) => (
                  <FormaText key={`${i}-${p.tool}`}>{`${i + 1}. ${p.why || p.tool}`}</FormaText>
                ))}
              </View>
            </Card>
          )}
          {state.steps.map((step, i) => {
            const status =
              step.status === "failed" && step.result?.error
                ? `Failed: ${step.result.error}`
                : STEP_STATUS[step.status];
            return (
              <View
                key={step.id}
                style={styles.step}
                accessible
                accessibilityLabel={`Step ${i + 1}, ${step.tool}, ${status}`}
              >
                <FormaText variant="label">{`${i + 1}. ${step.tool}`}</FormaText>
                <FormaText variant="caption">{status}</FormaText>
              </View>
            );
          })}
          <Card>
            <View style={styles.group} accessibilityState={{ busy: state.streaming }}>
              <FormaText variant="heading" accessibilityRole="header">Answer</FormaText>
              <FormaText>{agentAnswerText(state)}</FormaText>
              {state.replaced && (
                <FormaText variant="caption">
                  The model's draft did not match the catalogue, so this answer is built from the facts.
                </FormaText>
              )}
              {state.streaming && (
                <Button variant="secondary" size="sm" onPress={onStop}>Stop</Button>
              )}
              {cited.length > 0 && (
                <View style={styles.chips}>
                  {cited.map((name) => (
                    <Chip key={name} label={`Source: ${nameOf({ name })}`} onPress={() => router.push(`/pokemon/${name}`)} />
                  ))}
                </View>
              )}
            </View>
          </Card>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  panel: { gap: 12, paddingTop: 12 },
  group: { gap: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 4 },
  rowText: { flex: 1, gap: 2 },
  step: { gap: 2, paddingVertical: 4 },
});
