// A sheet of paper that comes up from the bottom edge for one short question: a time, a label, a person. It floats
// like the reply does, is dragged down or tapped away, and gives VoiceOver and the keyboard back when it leaves.
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { Modal, Pressable, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { MOTION, RADIUS, SPACE, useFocus } from "../theme";
import { useKeyboard } from "./keyboard";
import { Txt } from "./Txt";

const Edge = createContext<number>(SPACE.edge);
/** How far text stands from the side of what it lies on: a sheet is inset itself, so its text lines up with the page. */
export const useEdge = (): number => useContext(Edge);

export function Grabber() {
  const { c } = useFocus();
  return (
    <View style={{ height: 20, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: c.wellPressed }} />
    </View>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  /** For a sheet that must stay below the top of the screen however much it holds. */
  maxShare = 0.86,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  maxShare?: number;
}) {
  const { c } = useFocus();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const keyboard = useKeyboard();
  const [mounted, setMounted] = useState(open);
  const shown = useSharedValue(0);
  const drag = useSharedValue(0);
  if (open && !mounted) setMounted(true);

  const gone = useCallback(() => setMounted(false), []);
  useEffect(() => {
    if (!mounted) return;
    if (open) {
      drag.set(0);
      shown.set(reduced ? withTiming(1, { duration: MOTION.quick }) : withSpring(1, MOTION.spring));
    } else
      shown.set(
        withTiming(0, { duration: MOTION.quick, easing: MOTION.leave }, (done) => {
          if (done) scheduleOnRN(gone);
        }),
      );
  }, [open, mounted, reduced, shown, drag, gone]);

  const pan = Gesture.Pan()
    .activeOffsetY(10)
    .failOffsetX([-20, 20])
    .onUpdate((e) => {
      drag.set(Math.max(0, e.translationY));
    })
    .onEnd((e) => {
      if (e.translationY > 90 || e.velocityY > 700) scheduleOnRN(onClose);
      else drag.set(withSpring(0, MOTION.spring));
    });

  const veil = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const panel = useAnimatedStyle(() => ({
    opacity: reduced ? shown.get() : 1,
    transform: [
      { translateY: (reduced ? 0 : interpolate(shown.get(), [0, 1], [height * 0.6, 0])) + drag.get() },
    ],
  }));
  const bottom = Math.max(insets.bottom - 14, SPACE.inset);
  const lift = useAnimatedStyle(() => ({
    paddingBottom: Math.max(bottom, keyboard.height.get() + SPACE.inset),
  }));

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View style={[{ position: "absolute", inset: 0, backgroundColor: c.scrim }, veil]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={{ flex: 1 }}
            onPress={onClose}
          />
        </Animated.View>
        <Animated.View
          pointerEvents="box-none"
          style={[{ flex: 1, justifyContent: "flex-end", paddingHorizontal: SPACE.inset }, lift]}
        >
          <GestureDetector gesture={pan}>
            <Animated.View
              accessibilityViewIsModal
              onAccessibilityEscape={onClose}
              style={[
                {
                  maxHeight: height * maxShare,
                  width: "100%",
                  maxWidth: 520,
                  alignSelf: "center",
                  backgroundColor: c.paper,
                  borderRadius: RADIUS.paper + 4,
                  borderWidth: 0.5,
                  borderColor: c.paperLine,
                  boxShadow: c.shadowHigh,
                  overflow: "hidden",
                  paddingBottom: 12,
                },
                panel,
              ]}
            >
              <Grabber />
              {title ? (
                <Txt
                  size="ask"
                  medium
                  accessibilityRole="header"
                  style={{ paddingHorizontal: SPACE.paper, paddingTop: 4, paddingBottom: 12 }}
                >
                  {title}
                </Txt>
              ) : null}
              <Edge.Provider value={SPACE.paper}>{children}</Edge.Provider>
            </Animated.View>
          </GestureDetector>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}
