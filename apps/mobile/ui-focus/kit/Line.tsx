// The line that says what just happened and takes it back. In the run it lies on the desk, under the page; on other
// screens it floats at the bottom. Errors stay until read or acted on. Texts come from the app's toast queue.
import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut, useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dismissToast, type Toast, useToasts } from "../../src/state/toasts";
import { MOTION, SPACE, useFocus } from "../theme";
import { Txt } from "./Txt";

/** The newest thing worth a line: an error before anything else. `fresh` leaves out what was there before the screen. */
export function useLine(fresh = false): Toast | null {
  const all = useToasts();
  const [before] = useState(() => new Set(fresh ? all.map((t) => t.id) : []));
  const toasts = all.filter((t) => !before.has(t.id));
  const line = toasts.find((t) => t.tone === "error") ?? toasts.at(-1) ?? null;
  useEffect(() => {
    if (line) AccessibilityInfo.announceForAccessibility(line.text);
  }, [line]);
  return line;
}

function Words({ line, high }: { line: Toast; high: number }) {
  const { c } = useFocus();
  const action = line.actions?.[0];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: high, gap: 16 }}>
      <Txt
        testID="line"
        chrome
        numberOfLines={2}
        accessibilityLiveRegion="polite"
        style={{ flex: 1, color: line.tone === "error" ? c.alert : c.ink }}
      >
        {line.text}
      </Txt>
      {action || line.tone === "error" ? (
        <Pressable
          testID="line-action"
          accessibilityRole="button"
          onPress={action ? action.run : () => dismissToast(line.id)}
          hitSlop={{ left: 24, right: 24, top: 8, bottom: 16 }}
          style={({ pressed }) => ({
            minHeight: high,
            minWidth: SPACE.hit,
            alignItems: "flex-end",
            justifyContent: "center",
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <Txt chrome medium>
            {action?.label ?? "Close"}
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

/** On the desk: `height` is what shows below the page. */
export function DeskLine({ line, height }: { line: Toast; height: number }) {
  return (
    <Animated.View
      key={line.id}
      entering={FadeIn.duration(MOTION.quick).delay(60)}
      exiting={FadeOut.duration(60)}
      style={{ position: "absolute", left: SPACE.edge + 8, right: SPACE.edge + 8, bottom: 0, height }}
    >
      <Words line={line} high={Math.min(height, 40)} />
    </Animated.View>
  );
}

/** `top`: under the bar instead, where the bottom belongs to a field and its buttons. */
export function FloatingLine({ bottom = 0, top = false }: { bottom?: number; top?: boolean }) {
  const line = useLine(top);
  const { c } = useFocus();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  if (!line) return null;
  return (
    <Animated.View
      key={line.id}
      entering={reduced ? FadeIn.duration(1) : FadeIn.duration(MOTION.quick)}
      exiting={FadeOut.duration(MOTION.quick)}
      style={{
        position: "absolute",
        left: 16,
        right: 16,
        ...(top ? { top: insets.top + 56 } : { bottom: Math.max(insets.bottom, 16) + bottom }),
        zIndex: 20,
        borderRadius: 24,
        paddingHorizontal: 20,
        paddingVertical: 4,
        backgroundColor: c.paper,
        borderWidth: 0.5,
        borderColor: c.paperLine,
        boxShadow: c.shadow,
      }}
    >
      <Words line={line} high={SPACE.hit} />
    </Animated.View>
  );
}
