// Keep tab history across folds and rotation, even while compact screens draw their own glass controls.
import { NativeTabs } from "expo-router/native-tabs";
import { Platform } from "react-native";
import { TabBarProvider } from "../../../src/state/tabBar";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function TabsLayout() {
  const t = useTheme();
  return (
    <TabBarProvider>
      {(hidden) => (
        <NativeTabs
          hidden={hidden}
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
          {/* These lists use their tab's safe area and explicit bottom padding. Letting iOS
              adjust the first scroll view as well can inset the horizontal split picker. */}
          <NativeTabs.Trigger name="home" disableAutomaticContentInsets={Platform.OS === "ios"}>
            <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} />
            <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="inbox" disableAutomaticContentInsets={Platform.OS === "ios"}>
            <NativeTabs.Trigger.Icon sf={{ default: "tray", selected: "tray.fill" }} />
            <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="settings">
            <NativeTabs.Trigger.Icon sf={{ default: "gearshape", selected: "gearshape.fill" }} />
            <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger
            name="search"
            role="search"
            disableAutomaticContentInsets={Platform.OS === "ios"}
          >
            <NativeTabs.Trigger.Icon sf="magnifyingglass" />
            <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        </NativeTabs>
      )}
    </TabBarProvider>
  );
}
