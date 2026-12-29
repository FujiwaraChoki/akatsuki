// Root of Akatsuki Page (docs/redesign/PAGE.md): fonts, gestures, safe areas, theme, Convex and Better Auth. This folder
// holds routes only; everything a person sees is in ../ui-page.
import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { type ComponentProps, useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GlassProvider } from "../src/components/Glass";
import { StorageFailureScreen } from "../src/components/StorageFailure";
import { ENV } from "../src/env";
import { authClient } from "../src/lib/auth";
import { convex } from "../src/lib/clients";
import { FoldProvider } from "../src/lib/fold";
import { useSecureFailure } from "../src/lib/secure";
import { FONT_SOURCES } from "../src/theme/fonts";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { Type } from "../ui-page/parts/Type";
import { MARGIN, usePage } from "../ui-page/theme";

SplashScreen.preventAutoHideAsync().catch(() => {});

// The provider's type does not accept the Expo plugin's client, although it is one (see app/_layout.tsx).
type BetterAuthClientProp = ComponentProps<typeof ConvexBetterAuthProvider>["authClient"];

function NotConfigured() {
  const p = usePage();
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: MARGIN, gap: 12, backgroundColor: p.paper }}>
      <Type as="page">This build has no server addresses.</Type>
      <Type ink="faint">Set {ENV.missing.join(", ")} and build it again.</Type>
    </View>
  );
}

function Pages() {
  const p = usePage();
  const storage = useSecureFailure();
  if (storage) return <StorageFailureScreen failure={storage} />;
  return (
    <>
      <StatusBar style={p.mode === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{ headerShown: false, animation: "fade", contentStyle: { backgroundColor: p.paper } }}
      />
    </>
  );
}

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
            {ENV.env && convex && authClient ? (
              <ConvexBetterAuthProvider
                client={convex}
                authClient={authClient as unknown as BetterAuthClientProp}
              >
                <FoldProvider style={{ flex: 1 }}>
                  <Pages />
                </FoldProvider>
              </ConvexBetterAuthProvider>
            ) : (
              <NotConfigured />
            )}
          </ThemeProvider>
        </GlassProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
