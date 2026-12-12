import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as haptics from "../lib/haptics";
import { useMailDock } from "../state/tabBar";
import { useTheme } from "../theme/ThemeProvider";
import { DotHeadline } from "./Brand";
import { Glass, GlassGroup } from "./Glass";
import { Icon } from "./Icon";
import { Txt } from "./ui";

const destinations = [
  { name: "home", label: "Home" },
  { name: "inbox", label: "Inbox" },
  { name: "search", label: "Search" },
] as const;

export function MailHeading({ title, date, current }: { title: string; date?: string; current: string }) {
  const dock = useMailDock();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12, paddingBottom: 6 }}>
      <View style={{ flex: 1 }}>
        {date ? (
          <Txt variant="meta" tone="muted" style={{ marginBottom: 3, fontWeight: "500" }}>
            {date}
          </Txt>
        ) : null}
        {date ? (
          <DotHeadline text={title} style={{ lineHeight: 46, letterSpacing: -0.6 }} />
        ) : (
          <Txt
            variant="display"
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            style={{ lineHeight: 46, letterSpacing: -0.6 }}
          >
            {title}
          </Txt>
        )}
      </View>
      {!dock ? (
        <Glass interactive style={{ borderRadius: 22 }}>
          <Pressable
            accessibilityLabel="Compose"
            accessibilityRole="button"
            onPress={() => router.push("/compose")}
            style={({ pressed }) => [styles.menu, pressed && styles.pressed]}
          >
            <Icon name="compose" size={21} />
          </Pressable>
        </Glass>
      ) : null}
      <Glass interactive style={{ borderRadius: 22 }}>
        <Pressable
          accessibilityLabel="Mailboxes"
          accessibilityHint="Choose a mailbox or open Settings"
          accessibilityRole="button"
          onPress={() => router.push({ pathname: "/mailboxes", params: { current } })}
          style={({ pressed }) => [styles.menu, pressed && styles.pressed]}
        >
          <Icon name="all" size={21} />
        </Pressable>
      </Glass>
    </View>
  );
}

// The gradient extends only to the edge of the scroll view, leaving the native
// material free to pick up the colours of messages moving underneath it.
export function useMailInset() {
  const bottom = useSafeAreaInsets().bottom;
  return useMailDock() ? Math.max(12, bottom) + 84 : bottom + 56;
}

export function MailNavigation({
  active,
  onReselect,
}: {
  active: "home" | "inbox" | "mailbox";
  onReselect?: () => void;
}) {
  const t = useTheme();
  const bottom = Math.max(12, useSafeAreaInsets().bottom);
  const bg = t.colors.background;
  if (!useMailDock()) return null;
  return (
    <View pointerEvents="box-none" style={[styles.layer, { paddingBottom: bottom }]}>
      <LinearGradient
        pointerEvents="none"
        colors={[`${bg}00`, `${bg}B3`, bg]}
        locations={[0, 0.63, 1]}
        style={StyleSheet.absoluteFill}
      />
      <GlassGroup style={styles.dock} accessibilityRole="toolbar" accessibilityLabel="Mail">
        <Glass style={styles.tabs}>
          {destinations.map(({ name, label }) => {
            const selected = active === name;
            const ink = selected ? (t.mode === "dark" ? "#FFAEA8" : t.colors.accentText) : t.colors.text;
            return (
              <Pressable
                key={name}
                accessibilityRole={name === "search" ? "button" : "tab"}
                accessibilityState={{ selected }}
                accessibilityLabel={label}
                accessibilityHint={name === "search" ? "Long press for the command palette" : undefined}
                onLongPress={
                  name === "search"
                    ? () => router.push({ pathname: "/palette", params: { scopes: "list" } })
                    : undefined
                }
                onPress={() => {
                  if (selected) return onReselect?.();
                  haptics.tick();
                  if (name === "search") router.navigate("/search");
                  else if (name === "home") router.navigate("/home");
                  else router.navigate({ pathname: "/inbox", params: { mailbox: "inbox" } });
                }}
                style={({ pressed }) => [
                  styles.tab,
                  (pressed || selected) && {
                    backgroundColor: t.mode === "dark" ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.06)",
                  },
                ]}
              >
                <Icon name={name} size={24} filled={selected} color={ink} strokeWidth={selected ? 2 : 1.75} />
                <Txt
                  variant="caption"
                  numberOfLines={1}
                  style={{ color: ink, fontWeight: "600", fontSize: 11, lineHeight: 14 }}
                >
                  {label}
                </Txt>
              </Pressable>
            );
          })}
        </Glass>
        <Glass interactive tintColor={t.colors.accent} style={{ borderRadius: 30 }}>
          <Pressable
            accessibilityLabel="Compose"
            accessibilityRole="button"
            onPress={() => router.push("/compose")}
            style={({ pressed }) => [styles.compose, pressed && styles.pressed]}
          >
            <Icon name="compose" size={25} color={t.colors.onAccent} strokeWidth={2} />
          </Pressable>
        </Glass>
      </GlassGroup>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  layer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 30,
  },
  dock: { flexDirection: "row", alignItems: "center", width: "100%", maxWidth: 398, gap: 14 },
  tabs: { flex: 1, flexDirection: "row", padding: 4, borderRadius: 30, minHeight: 60 },
  tab: { flex: 1, minHeight: 52, alignItems: "center", justifyContent: "center", borderRadius: 26, gap: 3 },
  compose: { width: 60, height: 60, justifyContent: "center", alignItems: "center" },
  pressed: { opacity: 0.58 },
});
