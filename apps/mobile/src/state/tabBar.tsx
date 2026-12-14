// Native tabs preload screens. Resolve the navigation style once above their individual
// safe-area and fold providers so every header, dock and inset matches the actual bar.
import { router, useFocusEffect } from "expo-router";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFold } from "../lib/fold";
import { mailDockLayout } from "../vm/split";

const Dock = createContext(false);
const SetHidden = createContext<(hidden: boolean) => void>(() => {});

export function useMailDock() {
  return useContext(Dock);
}

export function leaveMailTab() {
  if (router.canGoBack()) router.back();
  else router.navigate("/inbox");
}

export function TabBarProvider({ children }: { children: (hidden: boolean) => ReactNode }) {
  const { width, height } = useWindowDimensions();
  const fold = useFold();
  const insets = useSafeAreaInsets();
  const dock = mailDockLayout(width, height, fold, insets);
  const [hidden, setHidden] = useState(false);
  return (
    <Dock.Provider value={dock}>
      <SetHidden.Provider value={setHidden}>{children(dock || hidden)}</SetHidden.Provider>
    </Dock.Provider>
  );
}

/** Only the focused tab's bulk toolbar can hide the native tab bar. */
export function useHideTabBar(hidden: boolean) {
  const setHidden = useContext(SetHidden);
  useFocusEffect(
    useCallback(() => {
      if (!hidden) return;
      setHidden(true);
      return () => setHidden(false);
    }, [hidden, setHidden]),
  );
}
