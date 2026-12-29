// The few symbols Page uses: on the command line, in plans, the calendar and the marks of what is chosen. SF Symbols on iOS, drawn ones in the browser preview.

import { SymbolView } from "expo-symbols";
import { Platform, View } from "react-native";
import { Icon, type IconName } from "../../src/components/Icon";

const SYMBOLS = {
  mic: "mic",
  up: "arrow.up",
  close: "xmark",
  stop: "stop.fill",
  check: "checkmark",
  back: "chevron.left",
  forward: "chevron.right",
} as const;
const DRAWN: Record<Exclude<keyof typeof SYMBOLS, "stop">, IconName> = {
  mic: "mic",
  up: "arrow-up",
  close: "close",
  check: "check",
  back: "chevron-left",
  forward: "chevron-right",
};

export function Glyph({
  name,
  size = 20,
  color,
}: {
  name: keyof typeof SYMBOLS;
  size?: number;
  color: string;
}) {
  if (Platform.OS === "ios")
    return (
      <SymbolView
        name={SYMBOLS[name]}
        size={size}
        weight={name === "mic" ? "regular" : "semibold"}
        tintColor={color}
        pointerEvents="none"
        accessibilityElementsHidden
      />
    );
  if (name === "stop")
    return (
      <View style={{ width: size * 0.7, height: size * 0.7, borderRadius: 3, backgroundColor: color }} />
    );
  return <Icon name={DRAWN[name]} size={size} color={color} strokeWidth={name === "mic" ? 1.75 : 2.25} />;
}
