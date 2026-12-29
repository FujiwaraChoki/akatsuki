// Text. Every word in Page goes through `Type`; `Word` is a word that does something, `Inline` one inside a sentence.
import type { ReactNode } from "react";
import {
  type AccessibilityProps,
  Pressable,
  type StyleProp,
  Text,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { HIT, type InkName, MAX_SCALE, TYPE, type TypeName, usePage } from "../theme";

export interface TypeProps extends TextProps {
  as?: TypeName;
  ink?: InkName;
}

export function Type({ as = "text", ink = "full", style, ...props }: TypeProps) {
  const p = usePage();
  return (
    <Text maxFontSizeMultiplier={MAX_SCALE[as]} {...props} style={[TYPE[as], { color: p.ink[ink] }, style]} />
  );
}

export interface WordProps extends AccessibilityProps {
  children: string;
  onPress: () => void;
  onLongPress?: () => void;
  ink?: InkName;
  as?: TypeName;
  disabled?: boolean;
  /** Pulls the word to the margin: the space around it is only for the finger. */
  align?: "left" | "right" | "none";
  style?: StyleProp<ViewStyle>;
}

/** A plain word that acts: 44 pt to hit, no box around it. */
export function Word({
  children,
  onPress,
  onLongPress,
  ink = "full",
  as = "word",
  disabled = false,
  align = "none",
  style,
  ...a11y
}: WordProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      {...a11y}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={{ left: 10, right: 10 }}
      style={({ pressed }) => [
        {
          minHeight: HIT,
          justifyContent: "center",
          opacity: disabled ? 0.35 : pressed ? 0.45 : 1,
          ...(align === "right" && { alignItems: "flex-end" as const }),
        },
        style,
      ]}
    >
      <Type as={as} ink={ink}>
        {children}
      </Type>
    </Pressable>
  );
}

/** A word inside a sentence: the sentence's own type, with a thread under it. */
export function Inline({
  children,
  onPress,
  ink,
  style,
  ...a11y
}: {
  children: ReactNode;
  onPress: () => void;
  ink?: InkName;
  style?: StyleProp<TextStyle>;
} & AccessibilityProps) {
  const p = usePage();
  return (
    <Text
      accessibilityRole="link"
      {...a11y}
      onPress={onPress}
      suppressHighlighting={false}
      style={[
        { textDecorationLine: "underline", textDecorationColor: p.thread },
        ink && { color: p.ink[ink] },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
