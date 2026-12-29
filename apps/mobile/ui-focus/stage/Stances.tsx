// The three replies, by name. The names sit above the paper's text like the tabs of one page: the chosen one in ink
// with a line under it that follows the finger when the text is swiped to the next.
import type { Stance } from "@akatsuki/pilot";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, {
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
} from "react-native-reanimated";
import { clear } from "../kit/Fade";
import { Txt } from "../kit/Txt";
import { SPACE, useFocus } from "../theme";

const GAP = 22;

export function StanceNames({
  stances,
  chosen,
  page,
  onChoose,
}: {
  stances: readonly Stance[];
  chosen: number | null;
  page: SharedValue<number>;
  onChoose: (i: number) => void;
}) {
  const { c } = useFocus();
  const [view, setView] = useState(0);
  const [boxes, setBoxes] = useState<Record<number, { x: number; w: number }>>({});
  const all = stances.map((_, i) => boxes[i]);
  const known = all.every((b) => b !== undefined);
  const steps = stances.map((_, i) => i);
  const xs = known ? all.map((b) => b!.x) : steps.map(() => 0);
  const ws = known ? all.map((b) => b!.w) : steps.map(() => 0);
  const lastBox = all.at(-1);
  const extra = known && lastBox ? Math.max(0, lastBox.x + lastBox.w + SPACE.paper - view) : 0;
  const many = stances.length > 1;

  const shift = useDerivedValue(() =>
    many ? -Math.min(extra, Math.max(0, interpolate(page.get(), steps, xs, "clamp") - SPACE.paper)) : 0,
  );
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: shift.get() }] }));
  const mark = useAnimatedStyle(() => ({
    opacity: known ? 1 : 0,
    width: many ? interpolate(page.get(), steps, ws, "clamp") : (ws[0] ?? 0),
    transform: [{ translateX: many ? interpolate(page.get(), steps, xs, "clamp") : (xs[0] ?? 0) }],
  }));
  // A name that does not fit goes out softly at the edge: there is more, and the text can be swiped to it.
  const more = useAnimatedStyle(() => ({
    opacity: interpolate(extra + shift.get(), [0, 16], [0, 1], "clamp"),
  }));
  const less = useAnimatedStyle(() => ({ opacity: interpolate(-shift.get(), [0, 16], [0, 1], "clamp") }));
  return (
    <View style={{ height: 40, overflow: "hidden" }} onLayout={(e) => setView(e.nativeEvent.layout.width)}>
      <Animated.View
        accessibilityRole="tablist"
        accessibilityLabel="Replies"
        style={[
          { flexDirection: "row", gap: GAP, paddingHorizontal: SPACE.paper, alignSelf: "flex-start" },
          strip,
        ]}
      >
        {stances.map((s, i) => (
          <Pressable
            key={s.label}
            testID={`stance-${i}`}
            accessibilityRole="tab"
            accessibilityLabel={s.label}
            accessibilityState={{ selected: i === chosen }}
            onPress={() => onChoose(i)}
            hitSlop={{ left: GAP / 2, right: GAP / 2, top: 4, bottom: 4 }}
            onLayout={(e) => {
              const { x, width } = e.nativeEvent.layout;
              setBoxes((b) => (b[i]?.x === x && b[i]?.w === width ? b : { ...b, [i]: { x, w: width } }));
            }}
            style={{ height: 40, justifyContent: "center" }}
          >
            <Txt chrome medium tone={i === chosen ? "ink" : "faint"} numberOfLines={1}>
              {s.label}
            </Txt>
          </Pressable>
        ))}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: 0,
              bottom: 5,
              height: 1.5,
              borderRadius: 1,
              backgroundColor: c.ink,
            },
            mark,
          ]}
        />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", right: 0, top: 0, bottom: 0, width: 56 }, more]}
      >
        <LinearGradient
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          colors={[clear(c.paper), c.paper]}
          locations={[0, 0.85]}
          style={{ flex: 1 }}
        />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", left: 0, top: 0, bottom: 0, width: 40 }, less]}
      >
        <LinearGradient
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          colors={[c.paper, clear(c.paper)]}
          locations={[0.15, 1]}
          style={{ flex: 1 }}
        />
      </Animated.View>
    </View>
  );
}
