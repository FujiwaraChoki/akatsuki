// Preserve contact photos and logos. Initials use a stable pair of accessible colours.
import type { Avatar } from "@akatsuki/wire";
import { memo, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { initialsOf } from "../vm/avatar";
import { avatarTone } from "../vm/avatars";

export const SenderAvatar = memo(function SenderAvatar({
  name,
  email,
  avatar,
  size = 42,
  unread = false,
  ringColor,
  colorKey,
}: {
  name: string;
  email: string | null;
  /** From `useAvatars`; null or undefined draws initials. */
  avatar?: Avatar | null;
  size?: number;
  unread?: boolean;
  /** The colour behind the avatar (the unread dot's cut-out ring). */
  ringColor?: string;
  colorKey?: string;
}) {
  const t = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const url = avatar && avatar.url !== failed ? avatar.url : null;
  const logo = avatar?.kind === "logo";
  const radius = logo ? Math.round(size * 0.28) : size / 2;
  const dot = Math.max(6, Math.round(size * 0.2));
  const tone = avatarTone(colorKey ?? (email || name), t.mode);
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {url ? (
        <View
          style={{
            width: size,
            height: size,
            borderRadius: radius,
            overflow: "hidden",
            backgroundColor: logo ? "#FFFFFF" : t.colors.surfaceStrong,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: logo ? t.colors.border : t.colors.borderSubtle,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Image
            source={{ uri: url }}
            onError={() => setFailed(url)}
            resizeMode={logo ? "contain" : "cover"}
            style={logo ? { width: size * 0.62, height: size * 0.62 } : { width: size, height: size }}
          />
        </View>
      ) : (
        <View
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: tone.background,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            maxFontSizeMultiplier={1.2}
            style={[
              t.text.bodyStrong,
              {
                color: tone.foreground,
                fontSize: Math.round(size * 0.35),
                lineHeight: Math.round(size * 0.44),
                letterSpacing: 0.3,
              },
            ]}
          >
            {initialsOf(name, email)}
          </Text>
        </View>
      )}
      {unread ? (
        <View
          style={{
            position: "absolute",
            right: -1,
            bottom: -1,
            width: dot + 5,
            height: dot + 5,
            borderRadius: (dot + 5) / 2,
            backgroundColor: ringColor ?? t.colors.background,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: t.colors.accentText }}
          />
        </View>
      ) : null}
    </View>
  );
});
