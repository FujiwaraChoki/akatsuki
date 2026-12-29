// How much of the screen the software keyboard covers, as a shared value that moves with the keyboard.
import { useEffect, useState } from "react";
import { Dimensions, Keyboard, type KeyboardEvent, Platform } from "react-native";
import { Easing, type SharedValue, useSharedValue, withTiming } from "react-native-reanimated";

/** The curve of the iOS keyboard, close enough that nothing drifts from it. */
const CURVE = Easing.bezier(0.17, 0.59, 0.4, 0.99);

export function useKeyboard(): { height: SharedValue<number>; open: boolean } {
  const height = useSharedValue(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const to = (h: number, e: KeyboardEvent | undefined) => {
      setOpen(h > 0);
      height.set(withTiming(h, { duration: e?.duration || 250, easing: CURVE }));
    };
    const covered = (e: KeyboardEvent) =>
      Math.max(0, Dimensions.get("screen").height - e.endCoordinates.screenY);
    const subs =
      Platform.OS === "ios"
        ? [
            Keyboard.addListener("keyboardWillChangeFrame", (e) => to(covered(e), e)),
            Keyboard.addListener("keyboardWillHide", (e) => to(0, e)),
          ]
        : [
            Keyboard.addListener("keyboardDidShow", (e) => to(e.endCoordinates.height, e)),
            Keyboard.addListener("keyboardDidHide", (e) => to(0, e)),
          ];
    return () => {
      for (const s of subs) s.remove();
    };
  }, [height]);
  return { height, open };
}
