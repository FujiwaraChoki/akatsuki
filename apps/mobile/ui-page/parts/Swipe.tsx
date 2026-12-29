// What a swipe to the left brings out from under a sentence or an entry: two words. A little way shows them, all the way
// does the second one. One at a time over the whole screen.
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import * as haptics from "../../src/lib/haptics";
import { createStore } from "../logic/pilot";
import { HIT, MARGIN, MOTION } from "../theme";
import { unread } from "./a11y";
import { Type } from "./Type";

/** Whose words are showing. */
const openRow = createStore<string | null>(null);
export const closeRow = (): void => openRow.set(null);
/** True when a tap only closed the words that were showing. */
export const tappedShut = (): boolean => {
  if (openRow.get() === null) return false;
  openRow.set(null);
  return true;
};

const WORD = 84;

export interface SwipeAct {
  title: string;
  run: () => void;
}

export function Swipe({
  id,
  near,
  far,
  children,
}: {
  id: string;
  /** The first word. */
  near?: SwipeAct | undefined;
  /** The word at the edge, and what a swipe all the way does. Without it nothing swipes. */
  far?: SwipeAct | undefined;
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  const past = useSharedValue(false);
  const [shown, setShown] = useState(false);
  const swipes = !!far;
  const farWidth = Math.max(92, (far?.title.length ?? 0) * 9 + 24);
  const reveal = (near ? WORD : 0) + farWidth + 8;
  const full = Math.min(width * 0.62, 300);

  useEffect(
    () =>
      openRow.subscribe(() => {
        const mine = openRow.get() === id;
        setShown(mine);
        if (!mine) x.value = withSpring(0, MOTION.spring);
      }),
    [id, x],
  );
  useEffect(() => {
    if (!swipes) x.value = withTiming(0, { duration: MOTION.turn });
  }, [swipes, x]);

  const go = () => {
    openRow.set(null);
    far?.run();
  };
  const settle = (open: boolean) => openRow.set(open ? id : openRow.get() === id ? null : openRow.get());

  const pan = usePanGesture({
    enabled: swipes,
    activeOffsetX: shown ? [-10, 10] : [-14, 100_000],
    failOffsetY: [-12, 12],
    onActivate: () => {
      "worklet";
      from.value = x.value;
    },
    onUpdate: (e) => {
      "worklet";
      const to = from.value + e.translationX;
      x.value = to > 0 ? to / 6 : to < -full ? -full + (to + full) / 3 : to;
      const over = x.value <= -full + 1;
      if (over !== past.value) {
        past.value = over;
        scheduleOnRN(haptics.impact);
      }
    },
    onDeactivate: (e) => {
      "worklet";
      if (past.value) {
        past.value = false;
        x.value = withTiming(-width, { duration: MOTION.turn, easing: MOTION.ease }, () => {
          x.value = 0;
        });
        scheduleOnRN(go);
        return;
      }
      const open = x.value < -reveal / 2 ? e.velocityX < 300 : e.velocityX < -500;
      x.value = withSpring(open ? -reveal : 0, MOTION.spring);
      scheduleOnRN(settle, open);
    },
  });

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const words = useAnimatedStyle(() => ({
    opacity: interpolate(-x.value, [24, reveal * 0.8], [0, 1], "clamp"),
    // They come in at the row's end, so its own words are never under them.
    transform: [{ translateX: interpolate(-x.value, [0, reveal], [reveal, 0], "clamp") }],
  }));
  const first = useAnimatedStyle(() => ({
    opacity: withTiming(past.value ? 0 : 1, { duration: MOTION.quick }),
  }));

  return (
    <>
      {far ? (
        <Animated.View
          pointerEvents={shown ? "auto" : "none"}
          {...unread()}
          style={[
            {
              position: "absolute",
              right: MARGIN - 4,
              top: 0,
              bottom: 0,
              flexDirection: "row",
              alignItems: "center",
            },
            words,
          ]}
        >
          {near ? (
            <Animated.View style={first}>
              <Behind
                width={WORD}
                onPress={() => {
                  openRow.set(null);
                  near.run();
                }}
              >
                {near.title}
              </Behind>
            </Animated.View>
          ) : null}
          <Behind width={farWidth} onPress={go}>
            {far.title}
          </Behind>
        </Animated.View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View collapsable={false} style={slide}>
          {children}
        </Animated.View>
      </GestureDetector>
    </>
  );
}

function Behind({ children, width, onPress }: { children: string; width: number; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        width,
        minHeight: HIT,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.45 : 1,
      })}
    >
      <Type as="word">{children}</Type>
    </Pressable>
  );
}
