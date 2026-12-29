// The signed-in part of Focus: waits for the session and for Convex to hold its token, then provides the mail state,
// the theme the person chose, the keyboard, what Akatsuki remembers, and the run.
import { useConvexAuth } from "convex/react";
import { Redirect, router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { FailureWatcher } from "../../src/components/Toasts";
import { authClient } from "../../src/lib/auth";
import { MemoryProvider } from "../../src/lib/memory";
import { signOutEverywhereOnDevice } from "../../src/lib/session";
import { KeyboardProvider } from "../../src/state/keyboard";
import { MailProvider, useMail } from "../../src/state/mail";
import { ThemeProvider } from "../../src/theme/ThemeProvider";
import { useSetup, Welcome } from "../../ui-focus/enter/Welcome";
import { TextAction } from "../../ui-focus/kit/Button";
import { Txt } from "../../ui-focus/kit/Txt";
import { RunProvider } from "../../ui-focus/state/run";
import { GlobalKeys, SessionEffects } from "../../ui-focus/state/Session";
import { SPACE, useFocus } from "../../ui-focus/theme";

/** While the session or its token is loading: the empty page, and after a while the reason and a way out. */
function Connecting() {
  const { c } = useFocus();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(id);
  }, []);
  return (
    <View
      style={{ flex: 1, backgroundColor: c.page, justifyContent: "center", paddingHorizontal: SPACE.edge }}
    >
      {slow ? (
        <View accessibilityLiveRegion="polite">
          <Txt size="ask" medium>
            Still connecting
          </Txt>
          <Txt size="body" tone="soft" style={{ marginTop: 8 }}>
            Akatsuki cannot be reached. Check your connection; this goes on by itself.
          </Txt>
          <TextAction
            label="Sign out"
            onPress={() =>
              signOutEverywhereOnDevice()
                .catch(() => {})
                .then(() => router.replace("/sign-in"))
            }
            style={{ alignSelf: "flex-start", marginTop: 8 }}
          />
        </View>
      ) : null}
    </View>
  );
}

function Shell() {
  const mail = useMail();
  const setup = useSetup();
  return (
    <ThemeProvider pref={mail.prefs?.theme}>
      <KeyboardProvider keymap={mail.prefs?.keymap ?? "superhuman"}>
        <MemoryProvider>
          <SessionEffects />
          <GlobalKeys />
          <FailureWatcher />
          {setup.needed ? (
            <Welcome onDone={setup.end} />
          ) : (
            <RunProvider>
              <Screens />
            </RunProvider>
          )}
        </MemoryProvider>
      </KeyboardProvider>
    </ThemeProvider>
  );
}

function Screens() {
  const { c, dark } = useFocus();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        statusBarStyle: Platform.OS === "ios" ? (dark ? "light" : "dark") : undefined,
        contentStyle: { backgroundColor: c.page },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="thread/[id]" />
      <Stack.Screen name="read" options={{ animation: "slide_from_bottom", gestureEnabled: false }} />
      <Stack.Screen name="rest" />
      <Stack.Screen name="mail" />
      <Stack.Screen name="settings/index" />
      <Stack.Screen name="settings/[page]" />
      <Stack.Screen name="new" options={{ animation: "slide_from_bottom", gestureDirection: "vertical" }} />
    </Stack>
  );
}

export default function AppLayout() {
  const session = authClient!.useSession();
  const convexAuth = useConvexAuth();
  if (session.isPending) return <Connecting />;
  if (!session.data) return <Redirect href="/sign-in" />;
  if (convexAuth.isLoading || !convexAuth.isAuthenticated) return <Connecting />;
  return (
    <MailProvider>
      <Shell />
    </MailProvider>
  );
}
