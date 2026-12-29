// The signed-in part of the app around the screens: the user's theme, the hardware keyboard, what Akatsuki remembers,
// the work after sign-in (user rows, this device, changes that waited for a connection, notifications), and the mail
// behind the page. The same duties as app/(app)/_layout.tsx, without any of its interface.
import { api } from "@akatsuki/convex";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { Redirect, router, usePathname } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import { FailureWatcher } from "../../src/components/Toasts";
import { authClient } from "../../src/lib/auth";
import { convex } from "../../src/lib/clients";
import { appVersion, deviceName, getDeviceId } from "../../src/lib/device";
import { MemoryProvider } from "../../src/lib/memory";
import {
  addResponseListener,
  installNotificationHandler,
  obtainPushToken,
  pushPermission,
} from "../../src/lib/push";
import { signOutEverywhereOnDevice } from "../../src/lib/session";
import { outbox } from "../../src/state/actions";
import { KeyboardProvider, useGlobalShortcuts } from "../../src/state/keyboard";
import { deviceTimeZone, MailProvider, useMail } from "../../src/state/mail";
import { ThemeProvider } from "../../src/theme/ThemeProvider";
import { notificationTarget } from "../../src/vm/notifications";
import { GO_PLACES } from "../logic/keys";
import { PageProvider } from "../logic/PageProvider";
import { forget, loadKept } from "../logic/state";
import { useActs } from "../logic/useActs";
import { MARGIN, usePage } from "../theme";
import { KeyboardInset } from "./keyboard";
import { Type, Word } from "./Type";

function SessionEffects() {
  const mail = useMail();
  const bootstrap = useMutation(api.me.bootstrap);
  const register = useMutation(api.devices.register);
  const did = useRef({ bootstrap: false, register: false, replay: false });

  useEffect(() => {
    if (mail.me !== null || did.current.bootstrap) return;
    did.current.bootstrap = true;
    bootstrap({ timezone: deviceTimeZone() }).catch(() => {
      did.current.bootstrap = false;
    });
  }, [mail.me, bootstrap]);

  useEffect(() => {
    if (!mail.me || did.current.register) return;
    did.current.register = true;
    (async () => {
      const deviceId = await getDeviceId();
      let expoPushToken: string | undefined;
      if (mail.prefs?.notifications !== "off" && (await pushPermission()) === "granted")
        expoPushToken = (await obtainPushToken().catch(() => ({ token: null }))).token ?? undefined;
      await register({
        deviceId,
        kind: "mobile",
        name: deviceName(),
        appVersion: appVersion(),
        ...(expoPushToken ? { expoPushToken } : {}),
      });
    })().catch(() => {
      did.current.register = false;
    });
  }, [mail.me, mail.prefs?.notifications, register]);

  useEffect(() => {
    if (!mail.entitled || did.current.replay || !convex) return;
    did.current.replay = true;
    const c = convex;
    outbox
      .replay(async (e) => {
        if (e.fn === "mail.apply") await c.mutation(api.mail.apply, e.args as never);
        else if (e.fn === "mail.snooze") await c.mutation(api.mail.snooze, e.args as never);
        else if (e.fn === "mail.unsnooze") await c.mutation(api.mail.unsnooze, e.args as never);
        else if (e.fn === "mail.undo") await c.mutation(api.mail.undo, e.args as never);
        else if (e.fn === "mail.setReminder") await c.mutation(api.mail.setReminder, e.args as never);
        return "done";
      }, Date.now())
      .catch(() => {});
  }, [mail.entitled]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    installNotificationHandler();
    return addResponseListener((data) => {
      const to = notificationTarget(data);
      if ("params" in to) router.navigate(to);
      else router.navigate("/");
    });
  }, []);
  return null;
}

/** While the session or its token is loading: empty paper; after a while it says why, with a way out. */
function Connecting() {
  const p = usePage();
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    const spin = setTimeout(() => setWaited(1), 900);
    const slow = setTimeout(() => setWaited(2), 12_000);
    return () => {
      clearTimeout(spin);
      clearTimeout(slow);
    };
  }, []);
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: MARGIN, backgroundColor: p.paper }}>
      {waited === 1 ? <ActivityIndicator color={p.ink.faint} accessibilityLabel="Connecting" /> : null}
      {waited === 2 ? (
        <>
          <Type as="page" accessibilityLiveRegion="polite">
            Still connecting to Akatsuki. Check your connection.
          </Type>
          <Word
            ink="soft"
            onPress={() =>
              void signOutEverywhereOnDevice()
                .catch(() => {})
                .then(() => router.replace("/sign-in"))
            }
          >
            Sign out
          </Word>
        </>
      ) : null}
    </View>
  );
}

/** The keys that work on every screen (logic/keys.ts). */
function Keys() {
  const acts = useActs();
  const place = (id: string) => () =>
    router.navigate({ pathname: "/mail", params: { place: GO_PLACES[id] as string } });
  useGlobalShortcuts({
    "compose.new": () => router.navigate("/compose"),
    "settings.open": () => router.navigate("/settings"),
    "help.shortcuts": () => router.navigate({ pathname: "/settings", params: { at: "help" } }),
    undo: () => void acts.undoLast(),
    "go.home": () => router.navigate("/"),
    ...Object.fromEntries(Object.keys(GO_PLACES).map((id) => [id, place(id)])),
  });
  return null;
}

/** Where somebody without a mailbox, or without a plan, may be. */
const OPEN = ["/welcome", "/connect", "/settings"];

/** The page needs mail: without any, the first thing is to connect it. */
function Gate({ children }: { children: ReactNode }) {
  const p = usePage();
  const mail = useMail();
  const accounts = useQuery(api.accounts.list, {});
  const path = usePathname();
  const nothing = !!mail.me && accounts !== undefined && (accounts.length === 0 || !mail.entitled);
  const away = nothing && !OPEN.includes(path);
  useEffect(() => {
    if (away) router.replace("/welcome");
  }, [away]);
  return (
    <View style={{ flex: 1 }}>
      {children}
      {away ? (
        <View
          style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: p.paper }}
        />
      ) : null}
    </View>
  );
}

function Inside({ children }: { children: ReactNode }) {
  const mail = useMail();
  // What was read and written belongs to this session.
  useEffect(() => {
    void loadKept();
    return forget;
  }, []);
  return (
    <ThemeProvider pref={mail.prefs?.theme}>
      <KeyboardProvider keymap={mail.prefs?.keymap ?? "superhuman"}>
        <MemoryProvider>
          <KeyboardInset>
            <SessionEffects />
            <FailureWatcher />
            <PageProvider>
              <Keys />
              <Gate>{children}</Gate>
            </PageProvider>
          </KeyboardInset>
        </MemoryProvider>
      </KeyboardProvider>
    </ThemeProvider>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const session = authClient!.useSession();
  const convexAuth = useConvexAuth();
  if (session.isPending) return <Connecting />;
  if (!session.data) return <Redirect href="/sign-in" />;
  // Queries sent before Convex holds this session's token fail with `unauthenticated`.
  if (convexAuth.isLoading || !convexAuth.isAuthenticated) return <Connecting />;
  return (
    <MailProvider>
      <Inside>{children}</Inside>
    </MailProvider>
  );
}
