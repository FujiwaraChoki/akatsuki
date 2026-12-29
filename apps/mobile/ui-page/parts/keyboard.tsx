// The height of the software keyboard on the UI thread, moving with the keyboard's own duration and curve.
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Dimensions, Keyboard, Platform, useWindowDimensions } from "react-native";
import type Animated from "react-native-reanimated";
import {
  type AnimatedRef,
  type SharedValue,
  scrollTo,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnUI } from "react-native-worklets";
import { LINE, MOTION } from "../theme";

interface KeyboardState {
  height: SharedValue<number>;
  /** Its resting height, 0 while it is away. Changes once per move. */
  open: number;
}
const Ctx = createContext<KeyboardState | null>(null);

export function KeyboardInset({ children }: { children: ReactNode }) {
  const height = useSharedValue(0);
  const [open, setOpen] = useState(0);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const move = (to: number, duration: number) => {
      height.value = duration > 0 ? withTiming(to, { duration, easing: MOTION.keyboard }) : to;
      setOpen(to);
    };
    if (Platform.OS === "ios") {
      const sub = Keyboard.addListener("keyboardWillChangeFrame", (e) =>
        move(Math.max(0, Dimensions.get("screen").height - e.endCoordinates.screenY), e.duration || 250),
      );
      const hide = Keyboard.addListener("keyboardWillHide", (e) => move(0, e.duration || 250));
      return () => {
        sub.remove();
        hide.remove();
      };
    }
    const show = Keyboard.addListener("keyboardDidShow", (e) => move(e.endCoordinates.height, 180));
    const hide = Keyboard.addListener("keyboardDidHide", () => move(0, 180));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [height]);
  return <Ctx.Provider value={{ height, open }}>{children}</Ctx.Provider>;
}

export function useKeyboardInset(): KeyboardState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useKeyboardInset outside KeyboardInset");
  return v;
}

/** Scrolls just enough to keep the line being written between the top of the screen and the command line. */
export function useCaretInView(list: AnimatedRef<Animated.ScrollView>, y: SharedValue<number>) {
  const { open } = useKeyboardInset();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const last = useRef<number | null>(null);
  const keep = useCallback(
    (bottom: number) => {
      const from = insets.top + 76;
      const to = height - (open > 0 ? open + 8 : insets.bottom) - LINE - 20;
      const by = bottom > to ? bottom - to : bottom - 25 < from ? bottom - 25 - from : 0;
      if (Math.abs(by) < 1) return;
      scheduleOnUI(() => {
        "worklet";
        scrollTo(list, 0, Math.max(0, y.value + by), true);
      });
    },
    [open, height, insets.top, insets.bottom, list, y],
  );
  // The keyboard arrives after the caret.
  useEffect(() => {
    if (open > 0 && last.current !== null) {
      const bottom = last.current;
      const t = setTimeout(() => keep(bottom), 40);
      return () => clearTimeout(t);
    }
  }, [open, keep]);
  return useCallback(
    (bottom: number) => {
      last.current = bottom;
      keep(bottom);
    },
    [keep],
  );
}
