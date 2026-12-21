import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing } from "react-native";

/** The system "reduce motion" setting, kept up to date while the app runs. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce, () => undefined);
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduce,
    );
    return () => sub.remove();
  }, []);
  return reduce;
}

/** Cards past this index appear without waiting: a long stagger feels slow. */
export const STAGGER_LIMIT = 8;
export const STAGGER_STEP_MS = 45;

/**
 * How long a grid card waits before it fades in. The first screenful
 * cascades; anything scrolled into view later, or any card when the system
 * asks for less motion, appears at once.
 */
export function entranceDelay(index: number, reduceMotion: boolean): number {
  if (reduceMotion || index < 0 || index >= STAGGER_LIMIT) return 0;
  return index * STAGGER_STEP_MS;
}

/**
 * Fade and lift in once, when the view first mounts. Returns the style to
 * spread on an Animated.View. Native driver only (opacity and transform).
 */
export function useEntrance(delay: number, reduceMotion: boolean, lift = 14) {
  const progress = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 320,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress, delay, reduceMotion]);
  return {
    opacity: progress,
    transform: [
      {
        translateY: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [lift, 0],
        }),
      },
    ],
  };
}

/**
 * A spring scale for something you press: call pressIn/pressOut from the
 * Pressable and spread `style` on an Animated.View around it.
 */
export function usePressScale(reduceMotion: boolean, to = 0.96) {
  const scale = useRef(new Animated.Value(1)).current;
  const spring = (value: number) =>
    Animated.spring(scale, {
      toValue: value,
      speed: 40,
      bounciness: value === 1 ? 8 : 0,
      useNativeDriver: true,
    }).start();
  return {
    style: { transform: [{ scale }] },
    pressIn: () => (reduceMotion ? undefined : spring(to)),
    pressOut: () => (reduceMotion ? undefined : spring(1)),
  };
}

/** A short pop (1 → 1.25 → 1) for a state change such as catching. */
export function usePop(reduceMotion: boolean) {
  const scale = useRef(new Animated.Value(1)).current;
  const pop = () => {
    if (reduceMotion) return;
    scale.setValue(1);
    Animated.sequence([
      Animated.timing(scale, {
        toValue: 1.25,
        duration: 110,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        speed: 18,
        bounciness: 12,
        useNativeDriver: true,
      }),
    ]).start();
  };
  return { style: { transform: [{ scale }] }, pop };
}
