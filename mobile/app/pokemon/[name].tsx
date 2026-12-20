import {
  Button,
  Card,
  ErrorState,
  FormaText,
  LoadingState,
} from "@forma/ui/native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { loadDetail, titleCase } from "../../src/api";
import { useSettings } from "../../src/settingsStore";
import type { Detail } from "../../src/api";
import { COMPARE_MAX, isCaught } from "../../src/model";
import { CreatureImage } from "../../src/CreatureImage";
import { Screen } from "../../src/Screen";
import { useStore } from "../../src/store";

const STAT_MAX = 255;

/** One creature. Deep link: pokedex://pokemon/<name> */
export default function PokemonScreen() {
  const { name = "" } = useLocalSearchParams<{ name: string }>();
  const { saved, ready, catchToggle, compareToggle, remember } = useStore();
  const { settings, nameOf } = useSettings();
  const [detail, setDetail] = useState<Detail | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const kept = saved.details[name];

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const d = await loadDetail(name);
      setDetail(d);
      if (d) remember(d);
    } catch {
      setFailed(true);
    }
  }, [name, remember]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const shown = detail ?? kept;
  if (!shown) {
    if (detail === null)
      return (
        <Screen>
          <ErrorState
            title={`No creature called ${titleCase(name)}`}
            headingLevel={1}
          />
        </Screen>
      );
    if (failed)
      return (
        <Screen>
          <ErrorState
            title="This creature could not be loaded"
            description="You are offline or the service cannot be reached, and it was not saved on this device."
            onRetry={load}
            headingLevel={1}
          />
        </Screen>
      );
    return <LoadingState label="Loading details" />;
  }

  // English keeps the API's display name; other languages use the names data.
  const title =
    settings.language === "en" ? shown.displayName : nameOf(shown);
  const caught = isCaught(saved, shown.name);
  const comparing = saved.compare.includes(shown.name);

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
    >
      <Stack.Screen options={{ title }} />
      <FormaText variant="heading" accessibilityRole="header">
        {`${title} #${String(shown.id).padStart(3, "0")}`}
      </FormaText>
      <CreatureImage id={shown.id} name={shown.name} size={200} />
      {failed && (
        <FormaText accessibilityRole="alert">
          Offline: showing the details saved on this device.
        </FormaText>
      )}
      <FormaText>{`Types: ${shown.types.map(titleCase).join(", ")}`}</FormaText>
      <FormaText>{`Height ${shown.height / 10} m · Weight ${
        shown.weight / 10
      } kg`}</FormaText>
      <FormaText>{`Abilities: ${shown.abilities
        .map(titleCase)
        .join(", ")}`}</FormaText>
      <View style={styles.row}>
        <Button
          variant={caught ? "secondary" : "primary"}
          onPress={() => catchToggle(shown)}
        >
          {caught ? "Release" : "Catch"}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            const ok = compareToggle(shown.name);
            setNotice(
              ok
                ? comparing
                  ? `Removed ${shown.displayName} from the comparison.`
                  : `Added ${shown.displayName} to the comparison.`
                : `You can compare up to ${COMPARE_MAX}. Remove one first.`,
            );
          }}
        >
          {comparing ? "Remove from compare" : "Add to compare"}
        </Button>
      </View>
      {notice && (
        <FormaText accessibilityRole="alert" accessibilityLiveRegion="polite">
          {notice}
        </FormaText>
      )}
      <Card>
        <FormaText variant="heading" accessibilityRole="header">
          Base stats
        </FormaText>
        {shown.stats.map((s) => (
          <View
            key={s.name}
            style={styles.stat}
            accessible
            accessibilityLabel={`${titleCase(s.name)} ${s.baseStat}`}
          >
            <FormaText style={styles.statName}>{titleCase(s.name)}</FormaText>
            <FormaText style={styles.statValue}>{String(s.baseStat)}</FormaText>
            <View style={styles.track}>
              <View
                style={[
                  styles.bar,
                  { width: `${Math.min(100, (s.baseStat / STAT_MAX) * 100)}%` },
                ]}
              />
            </View>
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  stat: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  statName: { width: 130 },
  statValue: { width: 40, textAlign: "right" },
  track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: "#D9DEE7" },
  bar: { height: 8, borderRadius: 4, backgroundColor: "#3557C7" },
});
