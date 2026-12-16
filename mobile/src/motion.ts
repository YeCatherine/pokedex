import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** The system "reduce motion" setting, kept up to date while the app runs. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce, () => undefined);
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduce
    );
    return () => sub.remove();
  }, []);
  return reduce;
}
