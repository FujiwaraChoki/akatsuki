// What has to happen once for a signed-in person, without a screen of its own (the same work as app/(app)/_layout):
// create the user, register this device, send what was done without a connection, open what a notification is about.
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { type Href, router } from "expo-router";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { convex } from "../../src/lib/clients";
import { appVersion, deviceName, getDeviceId } from "../../src/lib/device";
import {
  addResponseListener,
  installNotificationHandler,
  obtainPushToken,
  pushPermission,
} from "../../src/lib/push";
import { outbox, useThreadActions } from "../../src/state/actions";
import { useGlobalShortcuts } from "../../src/state/keyboard";
import { deviceTimeZone, useMail } from "../../src/state/mail";
import { notificationTarget } from "../../src/vm/notifications";
import { clearFocus } from "./stores";
import { tally } from "./tally";

/** The routes of the current app that a notification can name, as routes of Focus. */
export const focusRoute = (href: unknown): Href => {
  const path = typeof href === "string" ? href : ((href as { pathname?: string })?.pathname ?? "/");
  const params =
    typeof href === "object" && href ? (href as { params?: Record<string, string> }).params : undefined;
  const id = params?.threadId ?? /^\/thread\/([^/?]+)/.exec(path)?.[1];
  return id && !id.startsWith("[") ? { pathname: "/thread/[id]", params: { id } } : "/";
};

export function SessionEffects() {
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
    return addResponseListener((data) => router.push(focusRoute(notificationTarget(data))));
  }, []);

  // Signing out ends this component: nothing of the person stays behind for the next one.
  useEffect(
    () => () => {
      clearFocus();
      tally.set(new Map());
    },
    [],
  );
  return null;
}

/** The keys that work everywhere. */
export function GlobalKeys() {
  const { undoLast } = useThreadActions();
  const mail = (place?: string) =>
    router.navigate(place ? { pathname: "/mail", params: { place } } : "/mail");
  useGlobalShortcuts({
    undo: () => {
      undoLast();
    },
    "compose.new": () => router.push("/new"),
    "search.open": () => mail(),
    "help.shortcuts": () => router.navigate({ pathname: "/settings/[page]", params: { page: "help" } }),
    "settings.open": () => router.navigate("/settings"),
    "go.home": () => router.navigate("/"),
    "go.inbox": () => mail("inbox"),
    "go.all": () => mail("all"),
    "go.starred": () => mail("starred"),
    "go.sent": () => mail("sent"),
    "go.drafts": () => mail("drafts"),
    "go.snoozed": () => mail("snoozed"),
    "go.spam": () => mail("spam"),
    "go.trash": () => mail("trash"),
    "sends.scheduled": () => mail("scheduled"),
  });
  return null;
}
