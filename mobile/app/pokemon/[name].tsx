import {
  Button,
  Card,
  ErrorState,
  FormaText,
  LoadingState,
  useFormaTheme,
} from "@forma/ui/native";
import { typeHueOf } from "@pokedex/core";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, ScrollView, StyleSheet, View } from "react-native";
import { loadDetail, titleCase } from "../../src/api";
import { useSettings } from "../../src/settingsStore";
import type { Detail } from "../../src/api";
import { COMPARE_MAX, isCaught } from "../../src/model";
import { CreatureImage } from "../../src/CreatureImage";
import { dexNumber, ghostNumber, heroGradient } from "../../src/grid";
import { useEntrance, useReduceMotion } from "../../src/motion";
import { TypePills } from "../../src/TypePills";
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
  const { theme, mode } = useFormaTheme();
  const reduceMotion = useReduceMotion();
  const heroIn = useEntrance(0, reduceMotion, 24);
  const artIn = useEntrance(140, reduceMotion, 32);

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
  const title = settings.language === "en" ? shown.displayName : nameOf(shown);
  const caught = isCaught(saved, shown.name);
  const comparing = saved.compare.includes(shown.name);

  const hue = shown.types.length ? typeHueOf(shown.types[0]) : undefined;
  const dark = mode === "dark";

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
    >
      <Stack.Screen options={{ title }} />
      <Animated.View style={heroIn}>
        <LinearGradient
          colors={heroGradient(hue, dark, theme.color.subtle)}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.hero,
            {
              borderRadius: theme.radius.card,
              borderColor: caught ? theme.color.accent : theme.color.border,
            },
          ]}
        >
          <FormaText
            style={[styles.ghost, { color: theme.color.text }]}
            importantForAccessibility="no"
            accessibilityElementsHidden
          >
            {ghostNumber(shown.id)}
          </FormaText>
          <FormaText
            variant="caption"
            style={[styles.eyebrow, { color: theme.color.textMuted }]}
          >
            {caught ? "IN YOUR COLLECTION" : "NOT CAUGHT YET"}
          </FormaText>
          <FormaText
            style={[
              styles.number,
              { color: dark ? theme.color.accent : theme.color.accentText },
            ]}
            importantForAccessibility="no"
            accessibilityElementsHidden
          >
            {dexNumber(shown.id)}
          </FormaText>
          <FormaText
            style={[styles.name, { color: theme.color.text }]}
            accessibilityRole="header"
            accessibilityLabel={`${title} ${dexNumber(shown.id)}`}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {title.toUpperCase()}
          </FormaText>
          <View
            accessible
            accessibilityLabel={`Types: ${shown.types.map(titleCase).join(", ")}`}
          >
            <TypePills types={shown.types} size="large" />
          </View>
          <Animated.View style={[styles.artWrap, artIn]}>
            <View
              style={[styles.shadow, { backgroundColor: theme.color.text }]}
            />
            <CreatureImage id={shown.id} name={shown.name} size={220} plain />
          </Animated.View>
        </LinearGradient>
      </Animated.View>
      {failed && (
        <FormaText accessibilityRole="alert">
          Offline: showing the details saved on this device.
        </FormaText>
      )}
      <View style={styles.row}>
        <Button
          variant={caught ? "secondary" : "primary"}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
              () => undefined,
            );
            catchToggle(shown);
          }}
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
      <View style={styles.facts}>
        {[
          ["HEIGHT", `${shown.height / 10} m`],
          ["WEIGHT", `${shown.weight / 10} kg`],
          ["ABILITIES", shown.abilities.map(titleCase).join(", ")],
        ].map(([label, value]) => (
          <View
            key={label}
            style={[
              styles.fact,
              label === "ABILITIES" && styles.factWide,
              {
                backgroundColor: theme.color.surface,
                borderColor: theme.color.border,
                borderRadius: theme.radius.card - 4,
              },
            ]}
            accessible
            accessibilityLabel={`${titleCase(label.toLowerCase())} ${value}`}
          >
            <FormaText
              variant="caption"
              style={[styles.factLabel, { color: theme.color.textMuted }]}
            >
              {label}
            </FormaText>
            <FormaText style={styles.factValue}>{value}</FormaText>
          </View>
        ))}
      </View>
      <Card>
        <FormaText variant="heading" accessibilityRole="header">
          Base stats
        </FormaText>
        {shown.stats.map((s, i) => (
          <StatRow
            key={s.name}
            label={titleCase(s.name)}
            value={s.baseStat}
            index={i}
            color={hue ?? theme.color.accent}
            track={theme.color.subtle}
            reduceMotion={reduceMotion}
          />
        ))}
      </Card>
    </ScrollView>
  );
}

/** One base stat: the bar grows from empty when the page opens. */
function StatRow({
  label,
  value,
  index,
  color,
  track,
  reduceMotion,
}: {
  label: string;
  value: number;
  index: number;
  color: string;
  track: string;
  reduceMotion: boolean;
}) {
  const share = Math.min(1, value / STAT_MAX);
  const grow = useRef(new Animated.Value(reduceMotion ? share : 0)).current;
  useEffect(() => {
    if (reduceMotion) {
      grow.setValue(share);
      return;
    }
    const anim = Animated.timing(grow, {
      toValue: share,
      duration: 600,
      delay: 200 + index * 70,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [grow, share, index, reduceMotion]);
  return (
    <View
      style={styles.stat}
      accessible
      accessibilityLabel={`${label} ${value}`}
    >
      <FormaText style={styles.statName}>{label}</FormaText>
      <FormaText style={styles.statValue}>{String(value)}</FormaText>
      <View style={[styles.track, { backgroundColor: track }]}>
        <Animated.View
          style={[
            styles.bar,
            {
              backgroundColor: color,
              width: grow.interpolate({
                inputRange: [0, 1],
                outputRange: ["0%", "100%"],
              }),
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 14 },
  hero: { padding: 20, borderWidth: 1, overflow: "hidden", gap: 4 },
  ghost: {
    position: "absolute",
    left: 8,
    top: -18,
    fontSize: 140,
    lineHeight: 160,
    fontWeight: "900",
    fontStyle: "italic",
    letterSpacing: -6,
    opacity: 0.07,
  },
  eyebrow: { letterSpacing: 2, fontWeight: "600" },
  number: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "900",
    fontStyle: "italic",
  },
  name: {
    fontSize: 40,
    lineHeight: 46,
    fontWeight: "900",
    fontStyle: "italic",
    letterSpacing: -1,
    marginBottom: 8,
  },
  artWrap: { alignItems: "center", marginTop: 12 },
  shadow: {
    position: "absolute",
    bottom: -2,
    width: 140,
    height: 12,
    borderRadius: 6,
    opacity: 0.08,
  },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  fact: { flexGrow: 1, flexBasis: "40%", padding: 12, borderWidth: 1, gap: 2 },
  factWide: { flexBasis: "100%" },
  factLabel: { letterSpacing: 1.6, fontWeight: "600" },
  factValue: { fontSize: 17, fontWeight: "700" },
  stat: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  statName: { width: 130 },
  statValue: { width: 40, textAlign: "right", fontWeight: "700" },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" },
  bar: { height: 8, borderRadius: 4 },
});
