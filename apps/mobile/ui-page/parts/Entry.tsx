// One conversation in the index: who, about what, and when, on one line. What was not read yet is in a darker ink.
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, withTiming } from "react-native-reanimated";
import * as haptics from "../../src/lib/haptics";
import { MARGIN, MOTION, usePage } from "../theme";
import { unread } from "./a11y";
import { Glyph } from "./Glyph";
import { Swipe, type SwipeAct, tappedShut } from "./Swipe";
import { Type } from "./Type";

export function Entry({
  id,
  name,
  line,
  date,
  fresh = false,
  note,
  onOpen,
  onHold,
  near,
  far,
  chosen,
}: {
  id: string;
  /** Left out where a person's name stands above. */
  name?: string | undefined;
  line: string;
  date?: string;
  /** Not read yet. */
  fresh?: boolean;
  /** A second line, only when something is wrong. */
  note?: string | undefined;
  onOpen: () => void;
  onHold?: () => void;
  near?: SwipeAct | undefined;
  far?: SwipeAct | undefined;
  /** While choosing: whether this one is. */
  chosen?: boolean | undefined;
}) {
  const p = usePage();
  const reduced = useReducedMotion();
  const choosing = chosen !== undefined;
  const shift = useAnimatedStyle(() => {
    const to = choosing ? 34 : 0;
    return { transform: [{ translateX: reduced ? to : withTiming(to, { duration: MOTION.turn }) }] };
  });
  const mark = useAnimatedStyle(() => ({
    opacity: withTiming(choosing ? 1 : 0, { duration: MOTION.turn }),
  }));
  return (
    <Swipe id={id} near={choosing ? undefined : near} far={choosing ? undefined : far}>
      <Pressable
        accessibilityRole={choosing ? "checkbox" : "button"}
        accessibilityState={choosing ? { checked: chosen } : undefined}
        accessibilityLabel={[fresh ? "Unread" : "", name, line, date, note].filter(Boolean).join(", ")}
        accessibilityActions={
          choosing
            ? []
            : [
                ...(far ? [{ name: "far", label: far.title }] : []),
                ...(near ? [{ name: "near", label: near.title }] : []),
                ...(onHold ? [{ name: "more", label: "More" }] : []),
              ]
        }
        onAccessibilityAction={(e) => {
          const act = e.nativeEvent.actionName;
          if (act === "far") far?.run();
          else if (act === "near") near?.run();
          else if (act === "more") onHold?.();
        }}
        delayLongPress={320}
        onLongPress={
          onHold && !choosing
            ? () => {
                haptics.impact();
                onHold();
              }
            : undefined
        }
        onPress={() => {
          if (tappedShut()) return;
          if (choosing) haptics.tick();
          onOpen();
        }}
        style={({ pressed }) => ({ opacity: pressed ? 0.45 : 1 })}
      >
        <Animated.View
          {...unread()}
          style={[{ position: "absolute", left: MARGIN, top: 0, bottom: 0, justifyContent: "center" }, mark]}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: chosen ? 0 : 1.5,
              borderColor: p.thread,
              backgroundColor: chosen ? p.ink.full : "transparent",
            }}
          >
            {chosen ? <Glyph name="check" size={11} color={p.paper} /> : null}
          </View>
        </Animated.View>
        <Animated.View style={[{ paddingLeft: MARGIN, paddingRight: MARGIN + (choosing ? 34 : 0) }, shift]}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "baseline",
              gap: 14,
              minHeight: name ? 46 : 44,
              paddingVertical: name ? 8 : 7,
            }}
          >
            {/* The page's own type, as in the index of a book: who in full ink, and what about after it. */}
            <Type as="past" numberOfLines={1} ink="faint" style={{ flex: 1 }}>
              {name ? (
                <Type as="past" ink={fresh ? "full" : "soft"}>
                  {name}
                  {"\u2002"}
                </Type>
              ) : null}
              {name ? (
                line
              ) : (
                <Type as="past" ink={fresh ? "soft" : "faint"}>
                  {line}
                </Type>
              )}
            </Type>
            {date ? (
              <Type as="note" ink="faint" style={{ fontVariant: ["tabular-nums"] }}>
                {date}
              </Type>
            ) : null}
          </View>
          {note ? (
            <Type as="note" ink="accent" style={{ marginTop: -8, paddingBottom: 10 }}>
              {note}
            </Type>
          ) : null}
        </Animated.View>
      </Pressable>
    </Swipe>
  );
}
