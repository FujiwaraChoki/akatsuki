// A row that can be pushed aside: right for Done, left for Later when there is one. The word appears under the row
// as it moves and turns to full ink where letting go will do it. Every row has a button for the same thing.
import { createContext, type ReactNode, type RefObject, useContext, useRef } from "react";
import { useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import * as haptics from "../../src/lib/haptics";
import { MOTION, SPACE, useFocus } from "../theme";
import { Txt } from "./Txt";

const FAR = 96;

const Swiped = createContext<RefObject<number> | null>(null);
/** A press handler that ignores the end of a swipe. iOS cancels that press itself; a browser does not. */
export function useStillPress(onPress: () => void): () => void {
  const swiped = useContext(Swiped);
  return () => {
    if (!swiped || Date.now() - swiped.current > 300) onPress();
  };
}

export function SwipeRow({
  right,
  left,
  children,
}: {
  right?: { label: string; onSwipe: () => void };
  left?: {
    label: string;
    onSwipe: () => void /** The row waits for an answer and comes back. */;
    returns?: boolean;
  };
  children: ReactNode;
}) {
  const { c } = useFocus();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const past = useSharedValue(false);
  const swiped = useRef(0);
  const markSwiped = () => {
    swiped.current = Date.now();
  };
  const act = (side: "left" | "right") => {
    haptics.impact();
    (side === "right" ? right : left)?.onSwipe();
  };
  const returns = !!left?.returns;
  const [canRight, canLeft] = [!!right, !!left];
  const pan = Gesture.Pan()
    .activeOffsetX([-16, 16])
    .failOffsetY([-12, 12])
    .onUpdate((e) => {
      const free = e.translationX > 0 ? canRight : canLeft;
      x.set(free ? e.translationX : e.translationX * 0.15);
      const now = free && Math.abs(e.translationX) > FAR;
      if (now !== past.get()) {
        past.set(now);
        scheduleOnRN(haptics.tick);
      }
    })
    .onStart(() => scheduleOnRN(markSwiped))
    .onEnd(() => {
      scheduleOnRN(markSwiped);
      const go = past.get();
      past.set(false);
      if (!go) {
        x.set(withSpring(0, MOTION.spring));
        return;
      }
      const side = x.get() > 0 ? "right" : "left";
      if (reduced || (side === "left" && returns)) x.set(withSpring(0, MOTION.spring));
      else
        x.set(withTiming(side === "right" ? width : -width, { duration: MOTION.quick, easing: MOTION.out }));
      scheduleOnRN(act, side);
    });
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const one = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [0, 40, FAR], [0, 0.35, 1], "clamp"),
  }));
  const two = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [-FAR, -40, 0], [1, 0.35, 0], "clamp"),
  }));
  const word = { position: "absolute", top: 0, bottom: 0, justifyContent: "center" } as const;
  return (
    <View style={{ backgroundColor: c.desk, overflow: "hidden" }}>
      <Animated.View pointerEvents="none" style={[word, { left: SPACE.edge }, one]}>
        <Txt size="body" medium>
          {right?.label}
        </Txt>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[word, { right: SPACE.edge }, two]}>
        <Txt size="body" medium>
          {left?.label}
        </Txt>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ backgroundColor: c.page }, row]}>
          <Swiped value={swiped}>{children}</Swiped>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
