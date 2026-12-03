// A sender's picture (D-140, Home mockup "B · Briefing v3"): the contact's photo (round), the company's logo (a
// rounded square tile on white, so dark logos stay visible in the dark theme), else initials on the person's hue
// (D-147: `avatarColors` from @akatsuki/tokens, keyed by the lowercased address, the same on every client). Unread
// is a small ink dot on the corner, ringed in the colour behind the avatar so it reads as cut out.
import { avatarColors } from "@akatsuki/tokens";
import type { Avatar } from "@akatsuki/wire";
import { memo, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { fontFamily } from "../theme/theme";
import { initialsOf } from "../vm/avatar";

export const SenderAvatar = memo(function SenderAvatar({
  name,
  email,
  avatar,
  size = 36,
  unread = false,
  ringColor,
  colorKey,
}: {
  name: string;
  email: string | null;
  /** The hue's key (a lowercased email) when it differs from `email` (the account for your own threads). */
  colorKey?: string;
  /** From `useAvatars`; null or undefined draws initials. */
  avatar?: Avatar | null;
  size?: number;
  unread?: boolean;
  /** The colour behind the avatar (the unread dot's cut-out ring). */
  ringColor?: string;
}) {
  const t = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const url = avatar && avatar.url !== failed ? avatar.url : null;
  const logo = avatar?.kind === "logo";
  const radius = logo ? Math.round(size * 0.28) : size / 2;
  const dot = Math.max(7, Math.round(size * 0.3));
  const hue = avatarColors(t.mode, (colorKey ?? email ?? name).toLowerCase());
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
            backgroundColor: hue.bg,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            allowFontScaling={false}
            numberOfLines={1}
            style={{
              fontFamily: fontFamily("sans", 600),
              color: hue.fg,
              fontSize: Math.round(size * 0.38),
              lineHeight: Math.round(size * 0.46),
            }}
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
            style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: t.colors.foreground }}
          />
        </View>
      ) : null}
    </View>
  );
});
