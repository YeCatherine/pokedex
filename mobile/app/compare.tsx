import { Button, Card, EmptyState, FormaText } from "@forma/ui/native";
import { ScrollView, StyleSheet, View } from "react-native";
import { titleCase } from "../src/api";
import type { Detail } from "../src/api";
import { COMPARE_MAX, compareRows } from "../src/model";
import { Screen } from "../src/Screen";
import { useStore } from "../src/store";

/**
 * Up to three creatures side by side, from details kept on the device.
 * The highest value is marked in words, not only by colour.
 */
export default function Compare() {
  const { saved, compareToggle } = useStore();
  const picked = saved.compare
    .map((n) => saved.details[n])
    .filter((d): d is Detail => Boolean(d));
  const missing = saved.compare.filter((n) => !saved.details[n]);
  if (saved.compare.length === 0)
    return (
      <Screen>
        <EmptyState
          title="Nothing to compare"
          description={`Open a creature and choose "Add to compare" (up to ${COMPARE_MAX}).`}
          headingLevel={1}
        />
      </Screen>
    );
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
    >
      <View style={styles.row}>
        {saved.compare.map((n) => (
          <Button
            key={n}
            variant="secondary"
            size="sm"
            onPress={() => compareToggle(n)}
          >
            {`Remove ${saved.details[n]?.displayName ?? titleCase(n)}`}
          </Button>
        ))}
      </View>
      {missing.length > 0 && (
        <FormaText accessibilityRole="alert">{`Details not saved for ${missing
          .map(titleCase)
          .join(", ")}: open them online once.`}</FormaText>
      )}
      {compareRows(picked).map((row) => (
        <Card key={row.stat}>
          <FormaText variant="heading" accessibilityRole="header">
            {titleCase(row.stat)}
          </FormaText>
          {picked.map((d, i) => {
            const best = row.best.includes(i);
            return (
              <FormaText key={d.name} style={best ? styles.best : undefined}>
                {`${d.displayName}: ${row.values[i] ?? "unknown"}${
                  best ? " (highest)" : ""
                }`}
              </FormaText>
            );
          })}
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  best: { fontWeight: "700" },
});
