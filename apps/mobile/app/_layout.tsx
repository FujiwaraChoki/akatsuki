// Root: fonts, gesture handler, safe areas, Convex + Better Auth (§6.4). Screens under (app) need a session.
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
import { ToastHost } from "../src/components/Toasts";
import { Txt } from "../src/components/ui";
import { ENV } from "../src/env";
import { authClient } from "../src/lib/auth";
import { convex } from "../src/lib/clients";
import { FoldProvider } from "../src/lib/fold";
import { useSecureFailure } from "../src/lib/secure";
import { FONT_SOURCES } from "../src/theme/fonts";
import { ThemeProvider, useTheme } from "../src/theme/ThemeProvider";

SplashScreen.preventAutoHideAsync().catch(() => {});

// The provider's AuthClient type does not accept the Expo plugin's client type, although it is one (same package
// pair as convex/: @convex-dev/better-auth 0.12.5, better-auth 1.6.33).
type BetterAuthClientProp = ComponentProps<typeof ConvexBetterAuthProvider>["authClient"];

function NotConfigured({ missing }: { missing: string[] }) {
  const t = useTheme();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: t.colors.background,
        padding: t.space[3],
        justifyContent: "center",
        gap: t.space[2],
      }}
    >
      <Txt variant="heading">Akatsuki is not configured</Txt>
      <Txt variant="body" tone="secondary">
        This build has no server addresses. Set these variables and rebuild:
      </Txt>
      {missing.map((m) => (
        <Txt
          key={m}
          variant="code"
          tone="secondary"
          style={{
            fontSize: 13,
            paddingVertical: t.space[1],
            borderBottomWidth: 1,
            borderBottomColor: t.colors.borderSubtle,
          }}
        >
          {m}
        </Txt>
      ))}
    </View>
  );
}

function AppStack() {
  const t = useTheme();
  const storage = useSecureFailure();
  if (storage) return <StorageFailureScreen failure={storage} />;
  return (
    <>
      <StatusBar style={t.mode === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.colors.background } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="sign-in" options={{ animation: "fade" }} />
        <Stack.Screen name="auth/callback" options={{ animation: "fade" }} />
        <Stack.Screen name="(app)" options={{ animation: "fade" }} />
      </Stack>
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
                {/* Window coordinates of the iPhone Duo's fold, for toasts and sheets (src/lib/fold.tsx). */}
                <FoldProvider style={{ flex: 1 }}>
                  <AppStack />
                  <ToastHost />
                </FoldProvider>
              </ConvexBetterAuthProvider>
            ) : (
              <NotConfigured missing={ENV.missing} />
            )}
          </ThemeProvider>
        </GlassProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
