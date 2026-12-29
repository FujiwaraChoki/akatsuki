// What stays at the top while the pages change: where you are at the left, one glass button at the right.
import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SPACE } from "../theme";

export function TopBar({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        top: insets.top + 4,
        left: 0,
        right: 0,
        height: SPACE.hit,
        zIndex: 10,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingLeft: SPACE.edge,
        paddingRight: 16,
      }}
    >
      {left ?? <View />}
      {right ?? <View />}
    </View>
  );
}
