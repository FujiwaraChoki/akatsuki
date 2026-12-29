// The three things that can be pressed: Go (crimson, one per screen), Quiet (a well), and TextAction (words).
// Plus IconButton for the few symbols everyone knows. All are at least 44 pt high.
import { type ReactNode, useState } from "react";
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  type StyleProp,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import * as haptics from "../../src/lib/haptics";
import { FONT, SPACE, TYPE, useFocus } from "../theme";
import { Glyph, type GlyphName } from "./Glyph";
import { useEdge } from "./Sheet";
import { type Tone, Txt } from "./Txt";

/** The ring for hardware keyboards and the browser: ink, outside the shape. */
export function useRing(radius: number): { ring: ViewStyle | null; onFocus: () => void; onBlur: () => void } {
  const { c } = useFocus();
  const [on, setOn] = useState(false);
  return {
    ring: on
      ? {
          outlineColor: c.ink,
          outlineWidth: 2,
          outlineStyle: "solid",
          outlineOffset: 2,
          borderRadius: radius,
        }
      : null,
    onFocus: () => {
      // The browser focuses what is clicked too; only the keyboard's focus is shown.
      if (Platform.OS === "web" && !document.activeElement?.matches(":focus-visible")) return;
      setOn(true);
    },
    onBlur: () => setOn(false),
  };
}

export interface PressProps {
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  /** What VoiceOver reads when the words alone are not enough. */
  spoken?: string;
  hint?: string;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** The crimson button. `held`: it says no for now, but pressing it shows what is missing. */
export function GoButton({
  label,
  onPress,
  onLongPress,
  spoken,
  hint,
  disabled,
  held,
  wide,
  testID,
  style,
}: PressProps & { held?: boolean; wide?: boolean }) {
  const { c } = useFocus();
  const { ring, ...focus } = useRing(26);
  // Display Zoom makes a small iPhone 320 points wide.
  const narrow = useWindowDimensions().width < 360;
  const off = disabled || held;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!off }}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      {...focus}
      style={({ pressed }) => [
        {
          height: 52,
          minWidth: wide ? undefined : narrow ? 84 : 104,
          alignSelf: wide ? "stretch" : "auto",
          paddingHorizontal: narrow ? 18 : 28,
          borderRadius: 26,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: off ? c.well : pressed ? c.goPressed : c.go,
          transform: [{ scale: pressed && !off ? 0.97 : 1 }],
        },
        ring,
        style,
      ]}
    >
      <Txt chrome size="body" medium numberOfLines={1} style={{ color: off ? c.faint : c.onGo }}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** A second choice with a body: "Archive 6". */
export function QuietButton({ label, onPress, spoken, hint, disabled, testID, style }: PressProps) {
  const { c } = useFocus();
  const { ring, ...focus } = useRing(22);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      {...focus}
      style={({ pressed }) => [
        {
          minHeight: SPACE.hit,
          paddingHorizontal: 18,
          borderRadius: 22,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: pressed ? c.wellPressed : c.well,
          opacity: disabled ? 0.5 : 1,
        },
        ring,
        style,
      ]}
    >
      <Txt chrome medium numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** A word that does what it says. The target reaches past the letters; the letters keep the text edge. */
export function TextAction({
  label,
  onPress,
  onLongPress,
  spoken,
  hint,
  disabled,
  tone = "soft",
  underline,
  selected,
  size = "label",
  testID,
  style,
}: PressProps & { tone?: Tone; underline?: boolean; selected?: boolean; size?: "small" | "label" | "body" }) {
  const { ring, ...focus } = useRing(8);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled, ...(selected !== undefined && { selected }) }}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={{ left: 8, right: 8 }}
      {...focus}
      style={({ pressed }) => [
        { minHeight: SPACE.hit, justifyContent: "center", opacity: disabled ? 0.4 : pressed ? 0.5 : 1 },
        ring,
        style,
      ]}
    >
      <Txt
        chrome
        size={size}
        medium
        tone={tone}
        numberOfLines={1}
        style={underline ? { textDecorationLine: "underline" } : null}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

export function IconButton({
  name,
  label,
  onPress,
  onPressIn,
  onPressOut,
  hint,
  disabled,
  size = 19,
  color,
  background,
  testID,
  style,
}: PressProps & {
  name: GlyphName;
  size?: number;
  color?: string;
  background?: string;
  onPressIn?: (e: GestureResponderEvent) => void;
  onPressOut?: (e: GestureResponderEvent) => void;
}) {
  const { c } = useFocus();
  const { ring, ...focus } = useRing(22);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      {...focus}
      style={({ pressed }) => [
        {
          width: SPACE.hit,
          height: SPACE.hit,
          flexShrink: 1,
          minWidth: 32,
          borderRadius: 22,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: background,
          opacity: disabled ? 0.3 : pressed ? 0.5 : 1,
        },
        ring,
        style,
      ]}
    >
      <Glyph name={name} size={size} color={color ?? c.ink} />
    </Pressable>
  );
}

/** A full-width row that leads somewhere or does something: menus, pickers, lists. */
export function Row({
  title,
  detail,
  icon,
  trailing,
  onPress,
  tone = "ink",
  selected,
  last,
  tight,
  spoken,
  hint,
  testID,
}: {
  title: string;
  detail?: string;
  icon?: GlyphName;
  trailing?: ReactNode;
  onPress?: () => void;
  tone?: Tone;
  selected?: boolean;
  last?: boolean;
  /** One of many plain names: closer together. */
  tight?: boolean;
  spoken?: string;
  hint?: string;
  testID?: string;
}) {
  const { c } = useFocus();
  const edge = useEdge();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spoken ?? (detail ? `${title}, ${detail}` : title)}
      accessibilityHint={hint}
      accessibilityState={{ selected: !!selected }}
      onPress={() => {
        haptics.tick();
        onPress?.();
      }}
      style={({ pressed }) => ({
        paddingHorizontal: edge,
        backgroundColor: pressed ? c.well : "transparent",
      })}
    >
      <View
        style={{
          minHeight: tight ? 46 : 52,
          paddingVertical: tight ? 4 : 8,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          borderBottomWidth: last ? 0 : 0.5,
          borderBottomColor: c.line,
        }}
      >
        {icon ? <Glyph name={icon} size={19} color={tone === "alert" ? c.alert : c.ink} /> : null}
        <Txt size="body" tone={tone} medium={selected} style={{ flexShrink: 1 }} numberOfLines={2}>
          {title}
        </Txt>
        {detail ? (
          <Txt tone="faint" style={{ flex: 1, textAlign: "right" }} numberOfLines={1}>
            {detail}
          </Txt>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {trailing}
      </View>
    </Pressable>
  );
}

/** The style of every text field in Focus (react-native-web's outline is replaced by the caret). */
export const fieldStyle = (color: string, size: "label" | "body" | "ask" = "body") => ({
  fontFamily: FONT.regular,
  fontSize: TYPE[size].fontSize,
  letterSpacing: TYPE[size].letterSpacing,
  color,
  padding: 0,
  ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null),
});
