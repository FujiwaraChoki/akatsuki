// The page closing over a list where glass floats on it, so that no line of text is cut through by a control.
import { LinearGradient } from "expo-linear-gradient";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocus } from "../theme";

/** A colour of the theme without its opacity: "transparent" would fade through grey. */
export const clear = (color: string): string =>
  color.startsWith("#") ? `${color.slice(0, 7)}00` : color.replace(/^rgb\((.*)\)$/, "rgba($1, 0)");

export function Fade({ edge, reach }: { edge: "top" | "bottom"; reach?: number }) {
  const { c } = useFocus();
  const insets = useSafeAreaInsets();
  const none = clear(c.page);
  const top = edge === "top";
  return (
    <LinearGradient
      pointerEvents="none"
      colors={top ? [c.page, c.page, none] : [none, c.page, c.page]}
      // Solid down to the middle of the glass buttons: text goes under them, never through them.
      locations={top ? [0, (insets.top + 34) / (insets.top + 60), 1] : [0, 0.62, 1]}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        height: reach ?? (top ? insets.top + 60 : 116 + insets.bottom),
        ...(top ? { top: 0 } : { bottom: 0 }),
        zIndex: 5,
      }}
    />
  );
}

/** How far above a sheet their words begin to go. */
export const VEIL = 40;

/** Between their words and what lies on them: the lines go under it softly instead of being cut in half. */
export function Veil() {
  const { c } = useFocus();
  return (
    <>
      <LinearGradient
        pointerEvents="none"
        colors={[clear(c.page), c.page]}
        style={{ position: "absolute", left: 0, right: 0, top: 0, height: VEIL + 8 }}
      />
      <View
        style={{ position: "absolute", left: 0, right: 0, top: VEIL + 8, bottom: 0, backgroundColor: c.page }}
      />
    </>
  );
}
