// The one crimson thing on a screen: what moves you forward. It names what happens.
import { Pressable, type StyleProp, type ViewStyle } from "react-native";
import { LINE, usePage } from "../theme";
import { Type } from "./Type";

export function Button({
  title,
  onPress,
  onLongPress,
  hint,
  quiet = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  onLongPress?: () => void;
  hint?: string;
  /** Next to the crimson one: ink on a wash. */
  quiet?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePage();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [
        {
          minHeight: LINE,
          borderRadius: LINE / 2,
          paddingHorizontal: 22,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: quiet || disabled ? p.wash : p.accent,
          transform: [{ scale: pressed ? 0.97 : 1 }],
          opacity: pressed ? 0.9 : 1,
        },
        style,
      ]}
    >
      <Type
        as="word"
        ink={disabled ? "faint" : quiet ? "full" : "onAccent"}
        numberOfLines={1}
        // Two stand side by side, or one beside the line: large type gets a little smaller before it is cut.
        adjustsFontSizeToFit
        minimumFontScale={0.65}
      >
        {title}
      </Type>
    </Pressable>
  );
}
