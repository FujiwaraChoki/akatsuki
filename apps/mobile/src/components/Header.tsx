import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { Glass, GlassGroup } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { Txt } from "./ui";

/** Page titles sit between the glass Back control and the trailing action group. */
export function Header({
  title,
  onBack,
  backLabel = "Back",
  onTitlePress,
  onTitleLongPress,
  titleHint = "Choose a mailbox",
  right,
  subtitle,
  variant = "page",
  center,
}: {
  title: string;
  onBack?: () => void;
  backLabel?: string;
  onTitlePress?: () => void;
  onTitleLongPress?: () => void;
  titleHint?: string;
  right?: ReactNode;
  subtitle?: string | null;
  variant?: "page" | "bar" | "large";
  /** Centre the title (compose). */
  center?: boolean;
}) {
  const t = useTheme();
  const large = variant === "large";
  return (
    <GlassGroup
      style={{
        flexDirection: "row",
        alignItems: "center",
        minHeight: 60,
        paddingHorizontal: 18,
        paddingVertical: 8,
        gap: 14,
      }}
    >
      {onBack ? (
        <Glass interactive style={{ borderRadius: 22 }}>
          <HeaderButton label={backLabel} icon="chevron-left" onPress={onBack} />
        </Glass>
      ) : null}
      <Pressable
        style={{
          flex: 1,
          paddingHorizontal: onBack ? 0 : t.space[1],
          alignItems: center ? "center" : "flex-start",
        }}
        disabled={!onTitlePress && !onTitleLongPress}
        onPress={onTitlePress}
        onLongPress={onTitleLongPress}
        accessibilityRole={onTitlePress ? "button" : "header"}
        accessibilityHint={onTitlePress ? titleHint : undefined}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: large ? 6 : 4 }}>
          <Txt variant={large ? "large" : variant === "page" ? "heading" : "title"} numberOfLines={1}>
            {title}
          </Txt>
          {onTitlePress ? <Icon name="chevron-down" size={large ? 18 : 16} color={t.colors.muted} /> : null}
        </View>
        {subtitle ? (
          <Txt variant="meta" tone="muted" numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </Pressable>
      {right ? (
        <Glass style={{ flexDirection: "row", alignItems: "center", borderRadius: 22 }}>{right}</Glass>
      ) : null}
    </GlassGroup>
  );
}

/** A 44×44 header action: an icon (with the label for assistive tech) or a quiet word. */
export function HeaderButton({
  label,
  onPress,
  accent,
  hint,
  icon,
  filled,
}: {
  label: string;
  onPress: () => void;
  /** The screen's main word action (ink, medium). */
  accent?: boolean;
  hint?: string;
  icon?: IconName;
  /** A filled icon (a starred star). */
  filled?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      hitSlop={2}
      style={({ pressed }) => ({
        minHeight: 44,
        minWidth: 44,
        paddingHorizontal: icon ? 0 : t.space[1],
        justifyContent: "center",
        alignItems: "center",
        opacity: pressed ? 0.55 : 1,
      })}
    >
      {icon ? (
        <Icon name={icon} color={filled ? t.colors.accentText : t.colors.text} filled={filled} />
      ) : (
        <Txt variant={accent ? "bodyStrong" : "body"} tone={accent ? "text" : "tertiary"}>
          {label}
        </Txt>
      )}
    </Pressable>
  );
}
