import { FormaText, useFormaTheme } from "@forma/ui/native";
import { typeHueOf } from "@pokedex/core";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { memo } from "react";
import { Animated, Pressable, StyleSheet } from "react-native";
import { BallIcon } from "./Icons";
import { CreatureImage } from "./CreatureImage";
import { dexNumber, ghostNumber, heroGradient } from "./grid";
import { entranceDelay, useEntrance, usePop, usePressScale } from "./motion";
import { TypePills } from "./TypePills";

export const CARD_HEIGHT = 226;

type Props = {
  /** Columns in the grid: a lone card in the last row keeps its column's width. */
  columns: number;
  /** Position in the list, for the entrance cascade. */
  index: number;
  reduceMotion: boolean;
  id: number;
  name: string;
  displayName: string;
  /** From the visual index; empty when the catalogue's index lacks it. */
  types?: string[];
  caught: boolean;
  onOpen: () => void;
  onToggle: () => void;
};

/**
 * One Discover card, in the home page hero's style: the type's colour as a
 * gradient, the number large and faint behind the artwork, the name in bold
 * italic capitals and the types as outlined pills. It fades in on first
 * show, sinks a little while pressed, and the ball pops when you catch.
 *
 * Two targets, each at least 44 pt: the card opens the details, the ball
 * catches. The labels are the ones the Maestro flows and screen readers use.
 */
export const CreatureCard = memo(function CreatureCard({
  columns,
  index,
  reduceMotion,
  id,
  name,
  displayName,
  types = [],
  caught,
  onOpen,
  onToggle,
}: Props) {
  const { theme, mode } = useFormaTheme();
  const dark = mode === "dark";
  const hue = types.length ? typeHueOf(types[0]) : undefined;
  const entrance = useEntrance(
    entranceDelay(index, reduceMotion),
    reduceMotion,
  );
  const press = usePressScale(reduceMotion);
  const ball = usePop(reduceMotion);

  return (
    <Animated.View
      style={[
        styles.card,
        {
          maxWidth: `${100 / columns}%`,
          height: CARD_HEIGHT,
          borderRadius: theme.radius.card,
          backgroundColor: theme.color.surface,
          borderColor: caught ? theme.color.accent : theme.color.border,
          borderWidth: caught ? 2 : 1,
        },
        entrance,
      ]}
    >
      <Animated.View style={[styles.fill, press.style]}>
        <Pressable
          style={styles.open}
          accessibilityRole="button"
          accessibilityLabel={`${displayName}, number ${id}${caught ? ", caught" : ""}`}
          accessibilityValue={
            types.length ? { text: types.join(", ") } : undefined
          }
          accessibilityHint="Opens the details"
          onPressIn={press.pressIn}
          onPressOut={press.pressOut}
          onPress={onOpen}
        >
          <LinearGradient
            colors={heroGradient(hue, dark, theme.color.subtle)}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.art, { borderRadius: theme.radius.card - 4 }]}
          >
            <FormaText
              style={[styles.ghost, { color: theme.color.text }]}
              importantForAccessibility="no"
              accessibilityElementsHidden
            >
              {ghostNumber(id)}
            </FormaText>
            <CreatureImage
              id={id}
              name={name}
              size={112}
              variant="large"
              decorative
              plain
            />
          </LinearGradient>
          <FormaText
            variant="caption"
            style={[
              styles.number,
              { color: dark ? theme.color.accent : theme.color.accentText },
            ]}
          >
            {caught ? `${dexNumber(id)} · CAUGHT` : dexNumber(id)}
          </FormaText>
          <FormaText style={styles.name} numberOfLines={1}>
            {displayName.toUpperCase()}
          </FormaText>
          <TypePills types={types} size="small" />
        </Pressable>
      </Animated.View>
      <Animated.View style={[styles.toggleWrap, ball.style]}>
        <Pressable
          style={({ pressed }) => [
            styles.toggle,
            {
              backgroundColor: caught
                ? theme.color.accent
                : theme.color.surfaceRaised,
              borderColor: caught ? theme.color.accent : theme.color.border,
            },
            pressed && styles.pressed,
          ]}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={`${caught ? "Release" : "Catch"} ${displayName}`}
          accessibilityState={{ selected: caught }}
          onPress={() => {
            ball.pop();
            void Haptics.impactAsync(
              caught
                ? Haptics.ImpactFeedbackStyle.Light
                : Haptics.ImpactFeedbackStyle.Medium,
            ).catch(() => undefined);
            onToggle();
          }}
        >
          <BallIcon
            color={caught ? theme.color.textOnAccent : theme.color.textMuted}
            fill={theme.color.textOnAccent}
            caught={caught}
          />
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  card: { flex: 1, margin: 6, overflow: "hidden" },
  fill: { flex: 1 },
  open: { flex: 1, padding: 10, gap: 1 },
  art: {
    alignItems: "center",
    justifyContent: "center",
    height: 124,
    marginBottom: 8,
    overflow: "hidden",
  },
  ghost: {
    position: "absolute",
    left: 6,
    top: -6,
    fontSize: 58,
    lineHeight: 66,
    fontWeight: "900",
    fontStyle: "italic",
    letterSpacing: -2,
    opacity: 0.09,
  },
  number: { fontWeight: "800", fontStyle: "italic", letterSpacing: 0.4 },
  name: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "900",
    fontStyle: "italic",
    letterSpacing: -0.2,
    marginBottom: 4,
  },
  pressed: { opacity: 0.75 },
  toggleWrap: { position: "absolute", top: 8, right: 8 },
  toggle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
