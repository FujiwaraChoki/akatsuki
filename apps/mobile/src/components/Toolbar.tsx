// One grouped action surface, with the primary action named for clarity.
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { Keyboard, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { Glass, GlassGroup } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { Txt } from "./ui";

export function Toolbar({
  children,
  label,
  aboveKeyboard = false,
}: {
  children: ReactNode;
  label?: string;
  aboveKeyboard?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const t = useTheme();
  if (aboveKeyboard) {
    return (
      <View style={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10, alignItems: "center" }}>
        <GlassGroup style={{ width: "100%", maxWidth: 390, flexDirection: "row", gap: 12 }}>
          <Glass
            accessibilityRole="toolbar"
            accessibilityLabel={label}
            style={{ flex: 1, flexDirection: "row", padding: 2, borderRadius: 24 }}
          >
            {children}
          </Glass>
          <Glass interactive style={{ borderRadius: 24 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hide keyboard"
              onPress={Keyboard.dismiss}
              style={({ pressed }) => ({
                width: 48,
                height: 48,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.5 : 1,
              })}
            >
              <SymbolView name="keyboard.chevron.compact.down" size={22} tintColor={t.colors.text} />
            </Pressable>
          </Glass>
        </GlassGroup>
      </View>
    );
  }
  return (
    <View
      style={{
        alignItems: "center",
        paddingTop: 8,
        paddingHorizontal: 20,
        paddingBottom: Math.max(12, insets.bottom),
      }}
    >
      <Glass
        accessibilityRole="toolbar"
        accessibilityLabel={label}
        style={{
          flexDirection: "row",
          alignItems: "center",
          width: "100%",
          maxWidth: 390,
          minHeight: 56,
          padding: 6,
          borderRadius: 28,
        }}
      >
        {children}
      </Glass>
    </View>
  );
}

export function ToolbarButton({
  icon,
  label,
  onPress,
  hint,
  destructive,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  hint?: string;
  destructive?: boolean;
}) {
  const t = useTheme();
  const c = destructive ? t.colors.accentText : t.colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 44,
        minHeight: 44,
        alignItems: "center",
        justifyContent: "center",
        gap: 2,
        opacity: pressed ? 0.55 : 1,
      })}
    >
      <Icon name={icon} color={c} size={21} />
    </Pressable>
  );
}

/** The reply pill in a toolbar (Reply). */
export function ToolbarPill({
  icon,
  label,
  onPress,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: 44,
        paddingHorizontal: t.space[2],
        borderRadius: t.radius.full,
        backgroundColor: t.colors.accent,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={18} color={t.colors.onAccent} /> : null}
      <Txt variant="bodyStrong" tone="onAccent">
        {label}
      </Txt>
    </Pressable>
  );
}
