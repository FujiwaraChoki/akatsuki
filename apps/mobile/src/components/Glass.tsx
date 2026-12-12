// Glass belongs to the navigation layer. An opaque, raised surface keeps the same
// controls readable over scrolling text on older devices and with Reduce Transparency.
import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { AccessibilityInfo, Platform, View, type ViewProps } from "react-native";
import { useTheme } from "../theme/ThemeProvider";

const available = Platform.OS === "ios" && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
const GlassEnabled = createContext(false);

export function GlassProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(available);
  useEffect(() => {
    if (!available) return;
    let pending = true;
    const subscription = AccessibilityInfo.addEventListener("reduceTransparencyChanged", (reduced) => {
      pending = false;
      setEnabled(!reduced);
    });
    AccessibilityInfo.isReduceTransparencyEnabled().then((reduced) => {
      if (pending) setEnabled(!reduced);
    });
    return () => {
      pending = false;
      subscription.remove();
    };
  }, []);
  return <GlassEnabled.Provider value={enabled}>{children}</GlassEnabled.Provider>;
}

export function GlassGroup(props: ViewProps) {
  return useContext(GlassEnabled) ? <GlassContainer spacing={6} {...props} /> : <View {...props} />;
}

export function Glass({
  interactive = false,
  tintColor,
  style,
  ...props
}: ViewProps & { interactive?: boolean; tintColor?: string }) {
  const t = useTheme();
  const enabled = useContext(GlassEnabled);
  return enabled ? (
    <GlassView
      colorScheme={t.mode}
      glassEffectStyle="regular"
      isInteractive={interactive}
      tintColor={tintColor}
      style={[{ borderRadius: 32 }, style]}
      {...props}
    />
  ) : (
    <View
      style={[
        {
          borderRadius: 32,
          backgroundColor: tintColor ?? t.colors.surface,
          boxShadow: t.shadow.pop,
        },
        style,
      ]}
      {...props}
    />
  );
}
