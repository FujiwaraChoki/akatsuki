// A bottom sheet of actions (the thread's "More" menu). Each item shows its keyboard hint on devices with a
// keyboard, so the menu also teaches the shortcuts.

import { useRef } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOverlayFrame } from "../lib/fold";
import { useTheme } from "../theme/ThemeProvider";
import { HeaderButton } from "./Header";
import { Icon, type IconName } from "./Icon";
import { SheetModal } from "./SheetModal";
import { Txt } from "./ui";

export interface MenuItem {
  key: string;
  label: string;
  hint?: string | null;
  destructive?: boolean;
  /** A 20pt icon before the label (spec §4.6). */
  icon?: IconName;
  onPress: () => void;
}

export function ActionMenu({
  visible,
  onClose,
  items,
  title,
}: {
  visible: boolean;
  onClose: () => void;
  items: MenuItem[];
  title?: string;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const frame = useOverlayFrame();
  // UIKit cannot present the next sheet, file picker or alert while this menu is dismissing.
  const pending = useRef<(() => void) | null>(null);
  const choose = (item: MenuItem) => {
    if (pending.current) return;
    if (Platform.OS === "ios") pending.current = item.onPress;
    onClose();
    if (Platform.OS !== "ios") item.onPress();
  };
  const onDismiss = () => {
    const run = pending.current;
    pending.current = null;
    run?.();
  };
  return (
    <SheetModal
      visible={visible}
      transparent
      fade
      onRequestClose={onClose}
      onDismiss={onDismiss}
      statusBarTranslucent
    >
      <Pressable accessible={false} onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.scrim }} />
      <View
        accessibilityViewIsModal
        style={{
          position: "absolute",
          left: frame.left,
          right: frame.right,
          bottom: 0,
          maxHeight: "75%",
          backgroundColor: t.colors.background,
          borderTopLeftRadius: t.radius.xl,
          borderTopRightRadius: t.radius.xl,
          paddingBottom: insets.bottom + t.space[1],
          paddingTop: t.space[1],
          boxShadow: t.shadow.pop,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingLeft: t.space[3],
            paddingRight: t.space[1],
          }}
        >
          <Txt variant="label" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
            {title}
          </Txt>
          <HeaderButton label="Close menu" icon="close" onPress={onClose} />
        </View>
        <ScrollView>
          {items.map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              onPress={() => choose(item)}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                minHeight: 52,
                paddingHorizontal: t.space[3],
                backgroundColor: pressed ? t.colors.surfaceStrong : "transparent",
              })}
            >
              {item.icon ? (
                <View style={{ width: 32 }}>
                  <Icon name={item.icon} color={item.destructive ? t.colors.accentText : t.colors.tertiary} />
                </View>
              ) : null}
              <Txt
                variant="body"
                tone={item.destructive ? "accent" : "text"}
                style={{ flex: 1, fontSize: 16 }}
              >
                {item.label}
              </Txt>
              {item.hint ? (
                <Txt variant="code" tone="muted">
                  {item.hint}
                </Txt>
              ) : null}
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </SheetModal>
  );
}
