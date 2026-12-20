import { Button, Card, EmptyState, FormaText } from "@forma/ui/native";
import { router } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { titleCase } from "../src/api";
import { useSettings } from "../src/settingsStore";
import { useStore } from "../src/store";
import { APP_VERSION } from "../src/version";

/** Caught creatures, from the device: works offline and after a restart. */
export default function Collection() {
  const { saved, persistent, locked, catchToggle } = useStore();
  const { settings, nameOf } = useSettings();
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
    >
      {!persistent && (
        <FormaText accessibilityRole="alert">
          {locked
            ? "This device has a collection saved by a newer version of the app. It is kept as it is; what you catch here lasts until the app closes."
            : "This device would not save your collection: it lasts until the app closes."}
        </FormaText>
      )}
      {saved.collection.length === 0 ? (
        <EmptyState
          title="Nothing caught yet"
          description="Catch creatures from the list or their page."
          headingLevel={1}
        />
      ) : (
        saved.collection.map((entry) => {
          const d = saved.details[entry.name];
          const name =
            settings.language === "en"
              ? (d?.displayName ?? titleCase(entry.name))
              : nameOf({ id: entry.id ?? d?.id, name: entry.name });
          return (
            <Card key={entry.name}>
              <View style={styles.item}>
                <FormaText variant="label">{name}</FormaText>
                <FormaText variant="caption">
                  {d
                    ? `${d.types
                        .map(titleCase)
                        .join(", ")} · total ${d.stats.reduce(
                        (t, s) => t + s.baseStat,
                        0,
                      )}`
                    : "Details not saved yet"}
                </FormaText>
                <View style={styles.row}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={() => router.push(`/pokemon/${entry.name}`)}
                  >
                    {`Open ${name}`}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => catchToggle(entry)}
                  >
                    {`Release ${name}`}
                  </Button>
                </View>
              </View>
            </Card>
          );
        })
      )}
      <FormaText variant="caption">{`Version ${APP_VERSION}`}</FormaText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  item: { gap: 6 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
});
