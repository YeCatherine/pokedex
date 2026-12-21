import { FormaText, useFormaTheme } from "@forma/ui/native";
import { typeHueOf } from "@pokedex/core";
import { StyleSheet, View } from "react-native";

type Props = {
  types: string[];
  /** "small" on grid cards, "large" in the detail hero. */
  size?: "small" | "large";
  max?: number;
};

/**
 * A creature's types as outlined capital pills in the type's colour, as the
 * web home page draws them. Decorative for screen readers: the card or
 * hero that holds them already reads the types out.
 */
export function TypePills({ types, size = "small", max = 2 }: Props) {
  const { theme } = useFormaTheme();
  const large = size === "large";
  return (
    <View
      style={[styles.row, { minHeight: large ? 34 : 22 }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {types.slice(0, max).map((t) => (
        <View
          key={t}
          style={[
            styles.pill,
            large ? styles.pillLarge : styles.pillSmall,
            { borderColor: typeHueOf(t) ?? theme.color.borderStrong },
          ]}
        >
          <FormaText
            style={[
              large ? styles.textLarge : styles.textSmall,
              { color: theme.color.text },
            ]}
          >
            {t.toUpperCase()}
          </FormaText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  pill: { borderWidth: 1.5, borderRadius: 999 },
  pillSmall: { paddingHorizontal: 8, paddingVertical: 1 },
  pillLarge: { paddingHorizontal: 14, paddingVertical: 5 },
  textSmall: {
    fontSize: 10,
    lineHeight: 16,
    fontWeight: "700",
    letterSpacing: 1,
  },
  textLarge: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
});
