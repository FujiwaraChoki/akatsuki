// Keep tab history across folds and rotation, even while compact screens draw their own glass controls.
import { NativeTabs } from "expo-router/native-tabs";
import { TabBarProvider, useMailDock } from "../../../src/state/tabBar";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function TabsLayout() {
  const t = useTheme();
  const dock = useMailDock();
  return (
    <TabBarProvider>
      {(hidden) => (
        <NativeTabs
          hidden={hidden || dock}
          backBehavior="history"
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
