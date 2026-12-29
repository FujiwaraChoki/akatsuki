// A person: their photo or logo when there is one, else initials on their own tint.
import type { Avatar as AvatarData } from "@akatsuki/wire";
import { useState } from "react";
import { Image, View } from "react-native";
import { initialsOf } from "../../src/vm/avatar";
import { avatarTone } from "../../src/vm/avatars";
import { FONT, useFocus } from "../theme";
import { Txt } from "./Txt";

export function Avatar({
  name,
  email,
  data,
  size = 36,
}: {
  name: string;
  email: string | null;
  data?: AvatarData | null;
  size?: number;
}) {
  const { c, base } = useFocus();
  const [broken, setBroken] = useState<string | null>(null);
  const url = data && data.url !== broken ? data.url : null;
  const logo = data?.kind === "logo";
  const tone = avatarTone(email || name, base.mode);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: logo ? size * 0.28 : size / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: url ? (logo ? base.colors.paper : c.well) : tone.background,
        borderWidth: logo ? 0.5 : 0,
        borderColor: c.line,
      }}
    >
      {url ? (
        <Image
          source={{ uri: url }}
          onError={() => setBroken(url)}
          resizeMode={logo ? "contain" : "cover"}
          style={{ width: logo ? size * 0.64 : size, height: logo ? size * 0.64 : size }}
        />
      ) : (
        <Txt
          maxFontSizeMultiplier={1}
          style={{
            color: tone.foreground,
            fontFamily: FONT.medium,
            fontSize: Math.round(size * 0.36),
            lineHeight: Math.round(size * 0.46),
            letterSpacing: 0,
          }}
        >
          {initialsOf(name, email)}
        </Txt>
      )}
    </View>
  );
}
