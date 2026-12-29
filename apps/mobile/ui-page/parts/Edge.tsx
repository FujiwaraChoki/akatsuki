import type { ReactNode } from "react";
import Animated from "react-native-reanimated";
import { edge, usePage } from "../theme";

/** The top of a scrolled page: text fades under the status bar, and the day stands there small. */
export function Edge({ style, height, children }: { style?: object; height: number; children?: ReactNode }) {
  const p = usePage();
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: "absolute", left: 0, right: 0, top: 0, height: height + 16, paddingBottom: 14 },
        { alignItems: "center", justifyContent: "flex-end" },
        edge(p, "top", height - 6, height + 16),
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}
