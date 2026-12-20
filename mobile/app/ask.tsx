import { Button, FormaText, Input } from "@forma/ui/native";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Keyboard, ScrollView, StyleSheet } from "react-native";
import { AskBody } from "../src/AskBody";
import { useAsk } from "../src/useAsk";

/**
 * Ask: a question in plain words goes to the search service (through
 * pokedex-api). The screen shows a grounded answer and who wrote it, how
 * the question was understood (each editable part can be removed), the
 * types in the results to narrow by, and the matches. The answer streams:
 * the matches first, then the model's draft, then the checked answer; Stop
 * ends it and keeps the matches. A newer question cancels the older one.
 * The same mode lives in Search; this screen keeps the deep link.
 * Deep link: pokedex://ask?q=fastest+water+creature
 */
export default function Ask() {
  const params = useLocalSearchParams<{ q?: string }>();
  const ask = useAsk();
  const [text, setText] = useState(params.q ?? "");
  const { ask: run } = ask;

  // A deep link with a question asks it straight away.
  useEffect(() => {
    if (params.q?.trim()) run(params.q.trim());
  }, [params.q, run]);

  const submit = (q = text) => {
    const question = q.trim();
    if (!question) return;
    Keyboard.dismiss();
    setText(question);
    run(question);
  };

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
      <AskBody ask={ask} onExample={submit} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
});
