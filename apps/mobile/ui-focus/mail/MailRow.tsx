// One conversation in a list: who and when, then what. Whoever waits for an answer also says for what.
// Unread is full ink and medium weight, nothing else.
import { memo } from "react";
import { Platform, Pressable, View } from "react-native";
import { Glyph } from "../kit/Glyph";
import { useStillPress } from "../kit/SwipeRow";
import { Txt } from "../kit/Txt";
import type { RowWords } from "../logic/mail";
import { SPACE, useFocus } from "../theme";

/** The mark in front of a row while several are picked. */
export function Mark({ on }: { on: boolean }) {
  const { c } = useFocus();
  return (
    <View
      style={{
        width: 22,
        height: 22,
        borderRadius: 11,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: on ? c.ink : "transparent",
        borderWidth: on ? 0 : 1.5,
        borderColor: c.wellPressed,
      }}
    >
      {on ? <Glyph name="check" size={11} color={c.page} strong /> : null}
    </View>
  );
}

export const MailRow = memo(function MailRow({
  words,
  picking,
  picked,
  current,
  onPress,
  onLongPress,
  actions,
  onAction,
  testID,
}: {
  words: RowWords;
  picking: boolean;
  picked: boolean;
  /** The hardware keyboard is here. */
  current: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  /** What a swipe does, for VoiceOver. */
  actions?: { name: string; label: string }[];
  onAction?: (name: string) => void;
  testID?: string;
}) {
  const { c } = useFocus();
  const press = useStillPress(onPress);
  const { who, ask, subject, text, time, unread, starred, file, spoken } = words;
  return (
    <Pressable
      testID={testID}
      accessibilityRole={picking ? "checkbox" : "button"}
      accessibilityLabel={spoken}
      accessibilityState={picking ? { checked: picked } : undefined}
      accessibilityActions={picking ? undefined : actions}
      onAccessibilityAction={(e) => onAction?.(e.nativeEvent.actionName)}
      onPress={press}
      onLongPress={onLongPress}
      delayLongPress={320}
      style={({ pressed }) => ({
        paddingHorizontal: SPACE.edge,
        paddingVertical: 11,
        minHeight: 66,
        flexDirection: "row",
        alignItems: "center",
        gap: 16,
        backgroundColor: pressed || picked ? c.well : current ? c.lip : "transparent",
        ...(Platform.OS === "web" ? ({ userSelect: "none", outlineStyle: "none" } as object) : null),
      })}
    >
      {picking ? <Mark on={picked} /> : null}
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 12 }}>
          <Txt
            size="body"
            medium={unread}
            tone={unread ? "ink" : "soft"}
            numberOfLines={1}
            style={{ flex: 1 }}
          >
            {who}
          </Txt>
          <Txt chrome size="small" tone={unread ? "soft" : "faint"}>
            {time}
          </Txt>
        </View>
        {ask ? (
          <Txt numberOfLines={2} style={{ marginTop: 1 }}>
            {ask}
          </Txt>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Txt numberOfLines={1} tone={unread && !ask ? "ink" : "soft"} style={{ flex: 1 }}>
            {subject}
            {text ? (
              <Txt tone="faint">
                {"  "}
                {text}
              </Txt>
            ) : null}
          </Txt>
          {file ? <Glyph name="clip" size={13} color={c.faint} /> : null}
          {starred ? <Glyph name="starred" size={12} color={c.faint} /> : null}
        </View>
      </View>
    </Pressable>
  );
});

/** A heading between days. */
export function DayHead({ title, first }: { title: string; first: boolean }) {
  return (
    <Txt
      size="small"
      medium
      tone="soft"
      accessibilityRole="header"
      style={{ paddingHorizontal: SPACE.edge, paddingTop: first ? 8 : 24, paddingBottom: 4 }}
    >
      {title}
    </Txt>
  );
}

/** Before the first answer: the shape of what is coming, so nothing jumps when it arrives. */
export function Waiting() {
  const { c } = useFocus();
  return (
    <View accessibilityLabel="Loading" accessibilityRole="progressbar" style={{ paddingTop: 40 }}>
      {[0.62, 0.4, 0.55, 0.35, 0.6, 0.45, 0.5].map((w, i) => (
        <View
          key={w}
          style={{
            height: 66,
            paddingHorizontal: SPACE.edge,
            justifyContent: "center",
            gap: 10,
            opacity: 1 - i / 7,
          }}
        >
          <View style={{ width: `${w * 100}%`, height: 12, borderRadius: 6, backgroundColor: c.well }} />
          <View style={{ width: "86%", height: 9, borderRadius: 5, backgroundColor: c.lip }} />
        </View>
      ))}
    </View>
  );
}
