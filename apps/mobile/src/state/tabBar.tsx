// Lets a tab screen hide the bottom tab bar while it shows its own bottom toolbar (multi-select).

import { router } from "expo-router";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFold } from "../lib/fold";
import { splitLayout } from "../vm/split";

export function useMailDock() {
  const { width, height } = useWindowDimensions();
  const fold = useFold();
  const insets = useSafeAreaInsets();
  return width < height && splitLayout(width, fold, insets).mode === "single";
}

export function leaveMailTab() {
  if (router.canGoBack()) router.back();
  else router.navigate("/inbox");
}

const Ctx = createContext<(hidden: boolean) => void>(() => {});

export function TabBarProvider({ children }: { children: (hidden: boolean) => ReactNode }) {
  const [hidden, setHidden] = useState(false);
  return <Ctx.Provider value={setHidden}>{children(hidden)}</Ctx.Provider>;
}

/** Hides the tab bar while `hidden` is true (and shows it again when the screen goes away). */
export function useHideTabBar(hidden: boolean) {
  const set = useContext(Ctx);
  useEffect(() => {
    set(hidden);
    return () => set(false);
  }, [hidden, set]);
}
