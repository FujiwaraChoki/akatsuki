// "Copy code" cards above a conversation (Gmail-style): one per verification code found in the thread, newest
// first. Native views, not part of the sandboxed body document (the web view runs no script).
import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import { impact } from "../lib/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { FONT_FAMILIES } from "../theme/theme";
import { copyCodeLabel, type ThreadCode } from "../vm/codes";
import { Button, Txt } from "./ui";

/** How long the button reads "Copied". */
const COPIED_MS = 2000;

export function CodeCards({ codes }: { codes: readonly ThreadCode[] }) {
  const t = useTheme();
  if (codes.length === 0) return null;
  return (
    <View style={{ marginHorizontal: t.space[2], marginBottom: t.space["1_5"], gap: t.space[1] }}>
      {codes.map((c) => (
        <CodeCard key={`${c.messageId}:${c.code}`} code={c.code} />
      ))}
    </View>
  );
}

function CodeCard({ code }: { code: string }) {
  const t = useTheme();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = () => {
    Clipboard.setStringAsync(code)
      .then(() => {
        impact();
        setCopied(true);
        AccessibilityInfo.announceForAccessibility("Code copied");
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), COPIED_MS);
      })
      .catch(() => {});
  };

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: t.space["1_5"],
        paddingLeft: t.space[2],
        paddingRight: t.space["1_5"],
        paddingVertical: t.space["1_5"],
        borderRadius: t.radius.lg,
        backgroundColor: t.colors.surface,
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="meta" tone="muted">
          Verification code
        </Txt>
        <Txt
          selectable
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{
            fontFamily: FONT_FAMILIES.mono500,
            fontSize: 24,
            lineHeight: 30,
            letterSpacing: 0,
            fontVariant: ["tabular-nums"],
          }}
        >
          {code}
        </Txt>
      </View>
      <Button
        compact
        title={copied ? "Copied" : "Copy code"}
        accessibilityLabel={copyCodeLabel(code)}
        onPress={copy}
        style={{ minWidth: 104, backgroundColor: t.colors.background }}
      />
    </View>
  );
}
