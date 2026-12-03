// The bottom tab bar: Home (D-140), Inbox, Settings and Search, drawn by the system (UITabBar; Liquid Glass on iOS 26+, with
// Search as its own trailing button). Ink on paper: the selected tab is ink, the rest muted, no accent.
// On iOS 27 the system moves it into the vertical bar rail on a folded iPhone Duo and in landscape. Placement stays
// a tab bar: three tabs do not earn a sidebar, and on an open Duo or an iPad the width goes to the list and the
// conversation side by side (src/components/ReadingSplit.tsx).
import { NativeTabs } from "expo-router/native-tabs";
import { TabBarProvider } from "../../../src/state/tabBar";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function TabsLayout() {
  const t = useTheme();
  return (
    <TabBarProvider>
      {(hidden) => (
        <NativeTabs
          hidden={hidden}
          tintColor={t.colors.foreground}
          iconColor={{ default: t.colors.muted, selected: t.colors.foreground }}
          labelStyle={{
            default: { fontFamily: t.text.caption.fontFamily, color: t.colors.muted },
            selected: { fontFamily: t.text.caption.fontFamily, color: t.colors.foreground },
          }}
          backgroundColor={t.colors.background}
          indicatorColor={t.colors.surfaceStrong}
          minimizeBehavior="onScrollDown"
          preferredPlacement="tabBar"
        >
          <NativeTabs.Trigger name="home">
            <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} />
            <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="inbox">
            <NativeTabs.Trigger.Icon sf={{ default: "tray", selected: "tray.fill" }} />
            <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="settings">
            <NativeTabs.Trigger.Icon sf={{ default: "gearshape", selected: "gearshape.fill" }} />
            <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="search" role="search">
            <NativeTabs.Trigger.Icon sf="magnifyingglass" />
            <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        </NativeTabs>
      )}
    </TabBarProvider>
  );
}
