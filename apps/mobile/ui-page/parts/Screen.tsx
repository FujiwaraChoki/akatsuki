// A sheet of paper with everything a screen can open on it. A conversation is presented by UIKit above the page, so
// each screen has its own leaf and notes: one host at the root would open them underneath.
import { useIsFocused } from "expo-router";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import { usePage } from "../theme";
import { LeafHost } from "./Leaf";
import { Notes } from "./Notes";

export function Screen({ children, clear = false }: { children: ReactNode; clear?: boolean }) {
  const p = usePage();
  const focused = useIsFocused();
  return (
    <View
      style={[
        { flex: 1, backgroundColor: clear ? "transparent" : p.paper },
        // A browser scrolls to a field that takes the focus, also one still on its way up: `clip` cannot be scrolled.
        Platform.OS === "web" && ({ overflow: "clip" } as object),
      ]}
    >
      <LeafHost>
        {children}
        {focused ? <Notes /> : null}
      </LeafHost>
    </View>
  );
}
