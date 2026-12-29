// The sheet a conversation or a new letter lies on: the same paper as the page, opened out of the sentence that was
// touched and folded back into it. It moves itself, so that every way out (a word, a pull past the top, a swipe from the left
// edge, a sent letter) ends in the same place.
import { router, useCanGoBack } from "expo-router";
import {
  createContext,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { BackHandler, Keyboard, Platform, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import * as haptics from "../../src/lib/haptics";
import type { Origin } from "../logic/heading";
import { MOTION, usePage } from "../theme";
import { Screen } from "./Screen";

/** Where the heading of an open sheet begins, under the status bar and the line of words. */
export const HEAD_TOP = 60;

interface Folding {
  /** 0 folded, 1 open. */
  at: SharedValue<number>;
  fold(): void;
}
const Ctx = createContext<Folding | null>(null);
export function useFolding(): Folding {
  const v = useContext(Ctx);
  if (!v) throw new Error("useFolding outside Unfold");
  return v;
}

export interface UnfoldHandle {
  fold(): void;
}

export function Unfold({
  origin,
  children,
  onFold,
  ref,
}: {
  /** The sentence it grows from; without one it rises from the lower edge. */
  origin: Origin | null;
  children: ReactNode;
  /** Before it goes: save, put things back. */
  onFold?: () => void;
  ref?: Ref<UnfoldHandle>;
}) {
  const p = usePage();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const can = useCanGoBack();
  const [back] = useState(can);
  // Opened by a link: there is no page behind it to grow from.
  const at = useSharedValue(back ? 0 : 1);
  const drag = useSharedValue(0);
  const going = useRef(false);
  const before = useRef(onFold);
  before.current = onFold;

  useEffect(() => {
    if (back)
      at.value = withTiming(1, { duration: reduced ? MOTION.quick : MOTION.unfold, easing: MOTION.ease });
  }, [at, back, reduced]);

  const gone = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, []);
  const fold = useCallback(() => {
    if (going.current) return;
    going.current = true;
    Keyboard.dismiss();
    before.current?.();
    if (!back) return gone();
    at.value = withTiming(
      0,
      { duration: reduced ? MOTION.quick : MOTION.unfold, easing: MOTION.ease },
      (done) => {
        if (done) scheduleOnRN(gone);
      },
    );
  }, [at, back, gone, reduced]);
  useImperativeHandle(ref, () => ({ fold }), [fold]);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      fold();
      return true;
    });
    return () => sub.remove();
  }, [fold]);

  const edge = usePanGesture({
    activeOffsetX: 12,
    failOffsetY: [-24, 24],
    onUpdate: (e) => {
      "worklet";
      drag.value = Math.max(0, e.translationX);
    },
    onDeactivate: (e) => {
      "worklet";
      if (e.translationX > width * 0.32 || e.velocityX > 600) {
        scheduleOnRN(haptics.tick);
        drag.value = withTiming(width, { duration: MOTION.turn, easing: MOTION.ease });
        scheduleOnRN(fold);
      } else drag.value = withSpring(0, MOTION.spring);
    },
  });

  const from = origin ? { y: origin.y, height: origin.height } : null;
  const head = insets.top + HEAD_TOP;
  const veil = useAnimatedStyle(() => ({
    opacity:
      interpolate(at.value, [0, 0.6], [0, 1], "clamp") *
      interpolate(drag.value, [0, width], [1, 0.2], "clamp"),
  }));
  // Never the opacity of the sheet itself: Liquid Glass inside a view that was once transparent stays invisible.
  const sheet = useAnimatedStyle(() => {
    if (reduced || !from)
      return {
        top: 0,
        height,
        transform: [
          { translateX: drag.value },
          { translateY: reduced ? (at.value === 0 ? height : 0) : (1 - at.value) * height },
        ],
      };
    return {
      top: interpolate(at.value, [0, 1], [from.y, 0]),
      height: interpolate(at.value, [0, 1], [from.height, height]),
      transform: [{ translateX: drag.value }, { translateY: 0 }],
    };
  });
  const paper = useAnimatedStyle(() => ({
    opacity: reduced || !from ? 1 : interpolate(at.value, [0, 0.12], [0, 1], "clamp"),
  }));
  // The heading begins exactly where the sentence stood.
  const inner = useAnimatedStyle(() => ({
    transform: [{ translateY: reduced || !from ? 0 : interpolate(at.value, [0, 1], [-head, 0]) }],
  }));
  const api = useMemo(() => ({ at, fold }), [at, fold]);

  return (
    <Ctx.Provider value={api}>
      <Screen clear>
        <Animated.View
          pointerEvents="none"
          style={[
            { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: p.veil },
            veil,
          ]}
        />
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={fold}
          style={[
            { position: "absolute", left: 0, right: 0, overflow: "hidden" },
            Platform.OS === "web" && ({ overflow: "clip" } as object),
            sheet,
          ]}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: p.paper },
              paper,
            ]}
          />
          <Animated.View style={[{ height }, inner]}>{children}</Animated.View>
        </Animated.View>
        <GestureDetector gesture={edge}>
          <View style={{ position: "absolute", left: 0, top: insets.top + 60, bottom: 120, width: 18 }} />
        </GestureDetector>
      </Screen>
    </Ctx.Provider>
  );
}

/** What was not on the page before: it comes in while the sheet opens, and goes first when it folds. */
export function Unfolded({ children, style }: { children: ReactNode; style?: object }) {
  const { at } = useFolding();
  const fade = useAnimatedStyle(() => ({ opacity: interpolate(at.value, [0.35, 1], [0, 1], "clamp") }));
  return <Animated.View style={[style, fade]}>{children}</Animated.View>;
}
