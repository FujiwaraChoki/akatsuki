// Root of Akatsuki Focus (docs/redesign/FOCUS.md): fonts, gestures, safe areas, theme, Convex and Better Auth. This folder
// holds routes only; the screens belong in ../ui-focus.
import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { type ComponentProps, useEffect } from "react";
import { Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GlassProvider } from "../src/components/Glass";
import { ENV } from "../src/env";
import { authClient } from "../src/lib/auth";
import { convex } from "../src/lib/clients";
import { FONT_SOURCES } from "../src/theme/fonts";
import { ThemeProvider } from "../src/theme/ThemeProvider";

SplashScreen.preventAutoHideAsync().catch(() => {});

// The provider's type does not accept the Expo plugin's client, although it is one (see app/_layout.tsx).
type BetterAuthClientProp = ComponentProps<typeof ConvexBetterAuthProvider>["authClient"];

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_SOURCES);
  const ready = fontsLoaded || fontError !== null;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <GlassProvider>
          <ThemeProvider>
            <StatusBar style="auto" />
            {ENV.env && convex && authClient ? (
              <ConvexBetterAuthProvider
                client={convex}
                authClient={authClient as unknown as BetterAuthClientProp}
              >
                <Stack screenOptions={{ headerShown: false }} />
              </ConvexBetterAuthProvider>
            ) : (
              <Text style={{ margin: 48 }}>This build has no server addresses: {ENV.missing.join(", ")}</Text>
            )}
          </ThemeProvider>
        </GlassProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
