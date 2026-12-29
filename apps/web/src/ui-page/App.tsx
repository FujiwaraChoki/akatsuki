// The shell: who may be here, and what stands on every screen (the dot, three words, the command line).

import { pageDate } from "@akatsuki/pilot";
import type { Keymap } from "@akatsuki/shortcuts";
import { errorMessage, UiConfigProvider, useUiConfig } from "@akatsuki/ui";
import { Component, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, navigate, useLocation, useRoute } from "../app/router.tsx";
import type { Route } from "../app/routes.ts";
import { useBackend, useBodies } from "../backend/context.tsx";
import type { MeView } from "../backend/types.ts";
import { deviceId, deviceName } from "../lib/ids.ts";
import { onLocalWipe } from "../lib/kv.ts";
import { type AppearancePatch, useSyncServerTheme } from "../lib/theme.ts";
import { usePhone } from "./kit/motion.ts";
import { clearNotices, NoticeProvider } from "./kit/notices.tsx";
import { Word } from "./kit/Word.tsx";
import { CommandLine, go } from "./screens/CommandLine.tsx";
import { Help } from "./screens/Help.tsx";
import { Index } from "./screens/Index.tsx";
import { LetterScreen } from "./screens/Letter.tsx";
import { openThread, Page } from "./screens/Page.tsx";
import { Results } from "./screens/Results.tsx";
import { Setup } from "./screens/Setup.tsx";
import { SignIn } from "./screens/SignIn.tsx";
import { Settings } from "./screens/settings/Settings.tsx";
import { usePull } from "./screens/usePull.ts";
import { chooseNone } from "./state/chosen.ts";
import { clearDay } from "./state/day.ts";
import { clearDesk, restoreDrafts } from "./state/desk.ts";
import { found } from "./state/found.ts";
import { useKeyboard, useKeys } from "./state/keys.ts";
import { letter, resumeLetter } from "./state/letter.ts";
import { line, passOn } from "./state/line.ts";
import { MailProvider, reopen, useMail } from "./state/mail.tsx";
import { clearPrepared } from "./state/prepare.tsx";
import { useToday } from "./state/today.ts";

const KEYMAP_KEY = "ak:keymap";
const storedKeymap = (): Keymap => {
  try {
    return localStorage.getItem(KEYMAP_KEY) === "gmail" ? "gmail" : "superhuman";
  } catch {
    return "superhuman";
  }
};

/** Everything this interface remembers in memory goes with the account. */
export const forget = (): void => {
  clearDay();
  clearDesk();
  clearPrepared();
  clearNotices();
  letter.set(null);
  found.set(null);
  chooseNone();
  passOn.set(null);
  try {
    sessionStorage.removeItem("ak:page-said");
  } catch {
    // Storage is blocked: nothing was kept.
  }
};
onLocalWipe(forget);

export function App() {
  const [keymap, setKeymap] = useState<Keymap>(storedKeymap);
  const adopt = useCallback((k: Keymap) => {
    setKeymap(k);
    try {
      localStorage.setItem(KEYMAP_KEY, k);
    } catch {
      // It is asked for again next time.
    }
  }, []);
  return (
    <UiConfigProvider keymap={keymap}>
      <NoticeProvider>
        <Fatal>
          <Gate keymap={keymap} onKeymap={adopt} />
        </Fatal>
      </NoticeProvider>
    </UiConfigProvider>
  );
}

class Fatal extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    if (this.state.error === null) return this.props.children;
    return (
      <div className="pa">
        <main className="pa-page pa-nothing">
          <h1 className="pa-results__title">This page could not be written.</h1>
          <p className="pa-p pa-ink--faint">{errorMessage(this.state.error)}</p>
          <p className="pa-results__back">
            <Word full onClick={() => this.setState({ error: null })}>
              Try again
            </Word>
          </p>
        </main>
      </div>
    );
  }
}

/** Before there is anything to show. Quiet for a moment, so a fast start does not flash. */
function Wait({ label = "Opening" }: { label?: string }) {
  return (
    <div className="pa" aria-busy="true">
      <div className="pa-page">
        <p className="pa-p pa-p--wait" role="status">
          {label}
        </p>
      </div>
    </div>
  );
}

function Gate({ keymap, onKeymap }: { keymap: Keymap; onKeymap: (k: Keymap) => void }) {
  const auth = useBackend().useAuthState();
  const route = useRoute();
  const billing = route.name === "settings" && route.section === "billing";
  // A sign-in link comes back with `?ott=`: it is still being exchanged.
  const pending = new URLSearchParams(window.location.search).has("ott");
  useEffect(() => {
    if (pending) return;
    if (auth.status === "signed_out" && route.name !== "signin" && !billing)
      navigate("/signin", { replace: true });
    if (auth.status === "signed_in" && route.name === "signin") navigate("/", { replace: true });
  }, [auth.status, route.name, pending, billing]);
  if (auth.status === "loading" || (pending && auth.status === "signed_out")) return <Wait />;
  if (auth.status === "signed_out")
    return (
      <div className="pa" id="pa-root">
        <Dot />
        <SignIn billing={billing} />
      </div>
    );
  if (route.name === "signin") return <Wait />;
  return <SignedIn route={route} keymap={keymap} onKeymap={onKeymap} />;
}

const browserZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

function SignedIn({
  route,
  keymap,
  onKeymap,
}: {
  route: Route;
  keymap: Keymap;
  onKeymap: (k: Keymap) => void;
}) {
  const backend = useBackend();
  const me = backend.useMe();
  const m = backend.useMutations();
  const once = useRef({ bootstrap: false, zone: false });
  useEffect(() => {
    if (me === null && !once.current.bootstrap) {
      once.current.bootstrap = true;
      void m.bootstrap({ timezone: browserZone() }).catch(() => undefined);
    }
    if (me && !once.current.zone) {
      once.current.zone = true;
      const zone = browserZone();
      if (me.profile.timezone === "UTC" && zone !== "UTC")
        void m.updateProfile({ timezone: zone }).catch(() => undefined);
    }
  }, [me, m]);
  useEffect(() => {
    if (me) onKeymap(me.profile.prefs.keymap);
  }, [me, onKeymap]);
  const paid = window.location.pathname === "/billing/done";
  const settingUp = me ? me.profile.onboarding !== "done" : false;
  const allowed =
    route.name === "onboarding" || (route.name === "settings" && route.section === "billing" && !paid);
  useEffect(() => {
    if (settingUp && !allowed)
      navigate(paid ? "/onboarding?checkout=done" : "/onboarding", { replace: true });
  }, [settingUp, allowed, paid]);
  if (me === undefined) return <Wait />;
  if (me === null) return <Wait label="Setting up your account" />;
  // Setting up, and adding another mailbox, happen on a page of their own.
  if (route.name === "onboarding" || (settingUp && !allowed))
    return (
      <div className="pa" id="pa-root">
        <Dot />
        <Setup me={me} {...(route.name === "onboarding" && route.step && { step: route.step })} />
      </div>
    );
  return (
    <MailProvider me={me}>
      <Shell route={route} me={me} keymap={keymap} />
    </MailProvider>
  );
}

const Dot = () => <span className="pa-top__dot" aria-hidden="true" />;

function Shell({ route, me, keymap }: { route: Route; me: MeView; keymap: Keymap }) {
  const { m, tz, now, accounts, undoLast } = useMail();
  const backend = useBackend();
  const bodies = useBodies();
  const today = useToday();
  const phone = usePhone();
  const [help, setHelp] = useState(false);
  const { prefs } = me.profile;
  useSyncServerTheme(
    prefs.theme,
    prefs.density,
    useCallback((patch: AppearancePatch) => m.updatePrefs({ patch }), [m]),
  );
  useEffect(() => bodies.cache.setPersist(prefs.cacheBodiesOnDevice), [bodies, prefs.cacheBodiesOnDevice]);
  useEffect(() => {
    void m
      .registerDevice({ deviceId: deviceId(), kind: "web", name: deviceName(), appVersion: "0.0.0" })
      .catch(() => undefined);
  }, [m]);
  useEffect(() => void restoreDrafts(), []);
  useEffect(() => {
    reopen.current = (_key, draft) => {
      if (draft.mode !== "new" && draft.threadId) return openThread(draft.threadId);
      resumeLetter(draft);
      navigate("/compose");
    };
  }, []);
  useEffect(() => {
    const show = () => setHelp(true);
    document.addEventListener("pa:help", show);
    return () => document.removeEventListener("pa:help", show);
  }, []);

  const { platform } = useUiConfig();
  useKeyboard({ platform, keymap });
  useKeys(
    {
      "help.shortcuts": () => setHelp(true),
      undo: () => void undoLast(),
      "compose.new": () => navigate("/compose"),
      "palette.open": () => line.want("talk"),
      "search.ai": () => line.want("talk"),
      "compose.aiWrite": () => line.want("revise"),
      "compose.rewrite": () => line.want("revise"),
      "go.home": () => navigate("/home"),
      "go.inbox": () => go("inbox"),
      "go.starred": () => go("starred"),
      "go.drafts": () => go("drafts"),
      "go.sent": () => go("sent"),
      "go.all": () => go("all"),
      "go.reminders": () => go("scheduled"),
      "sends.scheduled": () => go("scheduled"),
      "go.snoozed": () => go("snoozed"),
      "go.spam": () => go("spam"),
      "go.trash": () => go("trash"),
      "settings.open": () => navigate("/settings"),
    },
    0,
  );

  const home = route.name === "mail" && route.view.kind === "home";
  const pull = usePull(phone && home && !route.threadId, () => {
    for (const a of accounts) void backend.worker.syncAccount(a._id).catch(() => undefined);
  });
  const date = pageDate(now, tz);
  const letterOpen = route.name === "compose";
  // Another screen starts at its top; opening something on it does not move it.
  const address = useLocation();
  const where =
    route.name === "mail"
      ? home
        ? "home"
        : `index:${address.replace(/\/t\/[^?]*/, "")}`
      : route.name === "search"
        ? `search:${route.q}`
        : route.name;
  const places = useRef(new Map<string, number>());
  const last = useRef(where);
  useEffect(() => {
    if (last.current === where) return;
    last.current = where;
    window.scrollTo?.({ top: places.current.get(where) ?? 0 });
  }, [where]);
  useEffect(() => {
    const keep = () => places.current.set(last.current, window.scrollY);
    window.addEventListener("scroll", keep, { passive: true });
    return () => window.removeEventListener("scroll", keep);
  }, []);
  const far = useScrolled(phone ? 96 : Number.POSITIVE_INFINITY);

  return (
    <div className="pa" id="pa-root">
      <a className="pa-skip" href="#pa-main">
        To the page
      </a>
      <header className="pa-top" data-far={far || undefined}>
        <Link className="pa-top__home" href="/home" aria-label="Akatsuki, today">
          <Dot />
        </Link>
        <span className="pa-top__date" aria-hidden="true">
          {date.weekday} {date.date}
        </span>
        <nav className="pa-top__nav" aria-label="Akatsuki">
          <Top href="/compose" on={letterOpen}>
            Write
          </Top>
          <Top href="/inbox" on={route.name === "mail" && !home}>
            Index
          </Top>
          <Top href="/settings" on={route.name === "settings"}>
            Settings
          </Top>
        </nav>
      </header>
      {pull.words && (
        <p className="pa-pull" role="status">
          {pull.words}
        </p>
      )}
      <div id="pa-main" tabIndex={-1} style={pull.by ? { transform: `translateY(${pull.by}px)` } : undefined}>
        <Screen route={route} today={today} />
      </div>
      <CommandLine today={today} />
      {help && <Help onClose={() => setHelp(false)} />}
    </div>
  );
}

function Top({ href, on, children }: { href: string; on: boolean; children: string }) {
  return (
    <Link className="pa-word" href={href} aria-current={on ? "page" : undefined}>
      {children}
    </Link>
  );
}

function Screen({ route, today }: { route: Route; today: ReturnType<typeof useToday> }) {
  switch (route.name) {
    case "mail":
      if (route.view.kind === "home") return <Page today={today} threadId={route.threadId ?? null} />;
      return <Index view={route.view} threadId={route.threadId ?? null} accountId={route.accountId} />;
    case "search":
      return <Results q={route.q} threadId={route.threadId ?? null} />;
    case "compose":
      return <LetterScreen />;
    case "settings":
      return <Settings section={route.section} />;
    case "onboarding":
    case "signin":
      return null;
    case "not_found":
      return <Nothing />;
  }
}

function Nothing() {
  useKeys({ "nav.back": () => navigate("/home") }, 1);
  return (
    <main className="pa-page pa-nothing">
      <h1 className="pa-results__title">There is nothing here.</h1>
      <p className="pa-p pa-ink--faint">The address may be old, or mistyped.</p>
      <p className="pa-results__back">
        <Word full onClick={() => navigate("/home")}>
          Back to today
        </Word>
      </p>
    </main>
  );
}

function useScrolled(px: number): boolean {
  const [far, setFar] = useState(false);
  useEffect(() => {
    if (!Number.isFinite(px)) return setFar(false);
    const on = () => setFar(window.scrollY > px);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [px]);
  return far;
}
