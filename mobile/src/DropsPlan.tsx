import { FormaText, useFormaTheme } from "@forma/ui/native";
import { StyleSheet, View } from "react-native";
import type { Place } from "./geo";
import { MAP_PLAN_NOTE } from "./mapSupport";
import { planOf, planSummary, type PlanDrop } from "./mapPlan";

const SIZE = 220;
const DOT = 14;

/**
 * Drops nearby without map tiles: the current place in the middle, the 40 m
 * catch ring around it and a dot for each drop, north up. Drawn with plain
 * views, so it works wherever the app runs. Screen readers hear one summary
 * (the list below carries each drop and its Catch button); the visible note
 * says what the picture is.
 */
export function DropsPlan({
  place,
  label,
  drops,
}: {
  place: Place;
  label: string;
  drops: (PlanDrop & { inRange?: boolean })[];
}) {
  const { theme } = useFormaTheme();
  const plan = planOf(place, drops);
  const inRange = new Set(drops.filter((d) => d.inRange).map((d) => d.id));
  const ring = plan.rangeRatio * SIZE;

  return (
    <View style={styles.wrap}>
      <View
        testID="drops-plan"
        accessible
        accessibilityRole="image"
        accessibilityLabel={planSummary(
          label,
          plan.points.length,
          inRange.size,
        )}
        style={[
          styles.frame,
          {
            borderColor: theme.color.border,
            backgroundColor: theme.color.surfaceRaised,
          },
        ]}
      >
        <View
          style={[
            styles.ring,
            {
              width: ring,
              height: ring,
              borderRadius: ring / 2,
              left: (SIZE - ring) / 2,
              top: (SIZE - ring) / 2,
              borderColor: theme.color.accent,
            },
          ]}
        />
        <FormaText variant="caption" style={styles.north}>
          N
        </FormaText>
        <View
          style={[
            styles.dot,
            styles.here,
            {
              backgroundColor: theme.color.accent,
              borderColor: theme.color.surface,
            },
          ]}
        />
        {plan.points.map((p) => (
          <View
            key={p.id}
            style={[
              styles.dot,
              {
                left: p.x * SIZE - DOT / 2,
                top: p.y * SIZE - DOT / 2,
                backgroundColor: inRange.has(p.id)
                  ? theme.color.accent
                  : theme.color.info,
                borderColor: theme.color.surface,
              },
            ]}
          />
        ))}
      </View>
      <FormaText variant="caption">{MAP_PLAN_NOTE}</FormaText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, alignItems: "center" },
  frame: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 1,
    overflow: "hidden",
  },
  ring: { position: "absolute", borderWidth: 2, borderStyle: "dashed" },
  north: { position: "absolute", top: 6, alignSelf: "center" },
  dot: {
    position: "absolute",
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 2,
  },
  here: { left: (SIZE - DOT) / 2, top: (SIZE - DOT) / 2 },
});
