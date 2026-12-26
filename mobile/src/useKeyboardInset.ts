import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/**
 * The height the keyboard covers, on Android only. Android draws apps edge
 * to edge, so the window no longer shrinks for the keyboard: a form at the
 * end of a scroll view stays under it and cannot be scrolled into view.
 * Padding the content by this much lets it scroll above the keyboard. iOS
 * gets the same from `automaticallyAdjustKeyboardInsets`.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    const shown = Keyboard.addListener("keyboardDidShow", (e) =>
      setInset(e.endCoordinates.height),
    );
    const hidden = Keyboard.addListener("keyboardDidHide", () => setInset(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return inset;
}
