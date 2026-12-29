// What the page itself cannot say: failures, and gestures that leave no trace on it ("Starred"). One line above the
// command line, with its undo. The queue is the app's own (src/state/toasts).
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOverlayFrame } from "../../src/lib/fold";
import { dismissToast, useToasts } from "../../src/state/toasts";
import { HIT, LINE, MOTION, usePage } from "../theme";
import { Appear } from "./Appear";
import { useKeyboardInset } from "./keyboard";
import { Type } from "./Type";

export function Notes() {
  const p = usePage();
  const toasts = useToasts();
  const insets = useSafeAreaInsets();
  const frame = useOverlayFrame();
  const _reduced = useReducedMotion();
  const keyboard = useKeyboardInset();
  const base = Math.max(insets.bottom - 8, 12);
  const lift = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, keyboard.height.value + 8 - base) }],
  }));
  if (toasts.length === 0) return null;
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        {
          position: "absolute",
          left: frame.left + 12,
          right: frame.right + 12,
          bottom: base + LINE + 12,
          alignItems: "center",
          gap: 8,
        },
        lift,
      ]}
    >
      {toasts.map((toast) => (
        <Appear
          key={toast.id}
          duration={MOTION.turn}
          rise={16}
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={{
            width: "100%",
            maxWidth: 560,
            minHeight: 48,
            paddingLeft: 20,
            paddingRight: 8,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            columnGap: 4,
            borderRadius: 24,
            borderCurve: "continuous",
            backgroundColor: p.leaf,
            boxShadow: p.shadow,
          }}
        >
          <Type
            as="note"
            style={{
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: 160,
              paddingVertical: 12,
              fontSize: 14,
              lineHeight: 20,
            }}
          >
            {toast.text}
          </Type>
          <View style={{ flexDirection: "row" }}>
            {[
              ...(toast.actions ?? []),
              ...(toast.durationMs === 0 && !toast.actions?.some((a) => a.label === "Dismiss")
                ? [{ label: "Dismiss", run: () => {} }]
                : []),
            ].map((a) => (
              <Pressable
                key={a.label}
                accessibilityRole="button"
                onPress={() => {
                  dismissToast(toast.id);
                  a.run();
                }}
                style={({ pressed }) => ({
                  minHeight: HIT,
                  paddingHorizontal: 12,
                  justifyContent: "center",
                  opacity: pressed ? 0.45 : 1,
                })}
              >
                <Type as="word" style={{ fontSize: 15 }}>
                  {a.label}
                </Type>
              </Pressable>
            ))}
          </View>
        </Appear>
      ))}
    </Animated.View>
  );
}
