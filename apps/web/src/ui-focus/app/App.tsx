// The root: providers, who may see what, and which page the address means.

import { useStore } from "@akatsuki/pilot/react";
import type { Keymap } from "@akatsuki/shortcuts";
import { errorMessage, UiConfigProvider } from "@akatsuki/ui";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTriage } from "../../ai/useTriage.ts";
import { navigate, useRoute } from "../../app/router.tsx";
import { formatRoute, type Route } from "../../app/routes.ts";
import { BackendProvider, useBackend, useBodies } from "../../backend/context.tsx";
import type { Backend, MeView } from "../../backend/types.ts";
import { ErrorBoundary } from "../../components/ErrorState.tsx";
import { deviceId, deviceName } from "../../lib/ids.ts";
import { useSyncServerTheme } from "../../lib/theme.ts";
import type { BodyCache } from "../../mail/bodyCache.ts";
import type { Gesture } from "../../mail/useMailActions.ts";
import { MailboxProvider, useMailbox } from "../data/mailbox.tsx";
import { Preparer } from "../data/prepare.tsx";
import { RunProvider, type RunView, useRunView } from "../data/run.ts";
import { wanted } from "../data/stores.ts";
import { inSetup, Setup } from "../enter/Setup.tsx";
import { SignIn } from "../enter/SignIn.tsx";
import { Home, Waiting } from "../home/Home.tsx";
import { view } from "../home/view.ts";
import { TextAction } from "../kit/controls.tsx";
import { KeyListener } from "../kit/keys.tsx";
import { NoticesProvider } from "../kit/notices.tsx";
import { LetterPage } from "../letter/LetterPage.tsx";
import { MailPage } from "../list/MailPage.tsx";
import { OpenPage } from "../list/OpenPage.tsx";
import { placeName } from "../list/places.ts";
import { SearchPage } from "../search/SearchPage.tsx";
import { SettingsPage } from "../settings/SettingsPage.tsx";
import { leave } from "../stage/motion.ts";
import { Bare } from "./Bare.tsx";
import { Shell } from "./Shell.tsx";

const KEYMAP_KEY = "ak:keymap";
function storedKeymap(): Keymap {
  try {
    return localStorage.getItem(KEYMAP_KEY) === "gmail" ? "gmail" : "superhuman";
  } catch {
    return "superhuman";
  }
}

const KeymapCtx = createContext<(k: Keymap) => void>(() => {});

export function App({
  backend,
  syncOrigin,
  bodyCache,
}: {
  backend: Backend;
  syncOrigin: string | null;
  bodyCache?: BodyCache;
}) {
  const [keymap, setKeymap] = useState<Keymap>(storedKeymap);
  return (
    <UiConfigProvider keymap={keymap}>
      <KeymapCtx value={setKeymap}>
        <BackendProvider backend={backend} syncOrigin={syncOrigin} bodyCache={bodyCache}>
          <KeyListener />
          <NoticesProvider>
            <ErrorBoundary fallback={(error, reset) => <Broken error={error} onRetry={reset} />}>
              <Gate />
            </ErrorBoundary>
          </NoticesProvider>
        </BackendProvider>
      </KeymapCtx>
    </UiConfigProvider>
  );
}

function Broken(props: { error: unknown; onRetry: () => void }) {
  return (
    <Bare>
      <Stopped {...props} />
    </Bare>
  );
}

function Stopped({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <article className="fo-stage fo-finish" role="alert">
      <h1 className="fo-display">This page stopped working.</h1>
      <p className="fo-lead fo-soft">{errorMessage(error)} What you wrote is kept on this device.</p>
      <p>
        <TextAction ink underline onClick={onRetry}>
          Try again
        </TextAction>
      </p>
    </article>
  );
}

const loading = (
  <Bare>
    <Waiting />
  </Bare>
);

function Gate() {
  const backend = useBackend();
  const auth = backend.useAuthState();
  const route = useRoute();
  // A sign-in link comes back with `?ott=`: the auth provider exchanges it, and it must not be dropped meanwhile.
  const pending = new URLSearchParams(window.location.search).has("ott");
  // The reminder about the plan and Stripe's own pages link to /billing: that address survives the way in.
  const billing = route.name === "settings" && route.section === "billing";
  useEffect(() => {
    if (pending) return;
    if (auth.status === "signed_out" && route.name !== "signin" && !billing)
      navigate("/signin", { replace: true });
    if (auth.status === "signed_in" && route.name === "signin") navigate("/", { replace: true });
  }, [auth.status, route.name, pending, billing]);
  if (auth.status === "loading" || (pending && auth.status === "signed_out")) return loading;
  if (auth.status === "signed_out")
    return (
      <Bare>
        <SignIn returnToBilling={billing} />
      </Bare>
    );
  return <SignedIn route={route} />;
}

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

function SignedIn({ route }: { route: Route }) {
  const backend = useBackend();
  const me = backend.useMe();
  const m = backend.useMutations();
  const setKeymap = useContext(KeymapCtx);
  // The rows normally come from the sign-up trigger; bootstrap is the idempotent fallback (app/App.tsx).
  const started = useRef(false);
  useEffect(() => {
    if (me !== null || started.current) return;
    started.current = true;
    void m.bootstrap({ timezone: zone() }).catch(() => undefined);
  }, [me, m]);
  const zoned = useRef(false);
  useEffect(() => {
    if (!me || zoned.current) return;
    zoned.current = true;
    if (me.profile.timezone === "UTC" && zone() !== "UTC")
      void m.updateProfile({ timezone: zone() }).catch(() => undefined);
  }, [me, m]);
  const keymap = me?.profile.prefs.keymap;
  useEffect(() => {
    if (!keymap) return;
    setKeymap(keymap);
    try {
      localStorage.setItem(KEYMAP_KEY, keymap);
    } catch {
      /* private window: the keys are right once the account has loaded */
    }
  }, [keymap, setKeymap]);
  const save = useMemo(() => (patch: object) => m.updatePrefs({ patch }), [m]);
  useSyncServerTheme(me?.profile.prefs.theme, me?.profile.prefs.density, save);
  if (!me) return loading;
  if (inSetup(route, me.profile.onboarding)) return <Setup me={me} route={route} />;
  return <Mail me={me} route={route} />;
}

function Mail({ me, route }: { me: MeView; route: Route }) {
  const run = useRef<RunView | null>(null);
  const onUndone = (g: Gesture) => {
    leave("back");
    run.current?.undone(g.threadIds);
  };
  return (
    <MailboxProvider me={me} onUndone={onUndone} waiting={loading}>
      <Running route={route} runRef={run} />
    </MailboxProvider>
  );
}

function Running({ route, runRef }: { route: Route; runRef: { current: RunView | null } }) {
  const value = useRunView();
  runRef.current = value;
  const { run } = value;
  const asked = useStore(wanted);
  const { reading } = useStore(view);
  const open = route.name === "mail" || route.name === "search" ? route.threadId : undefined;
  // First what is on screen, then whoever comes next, then the notes at the end.
  const i = run.current ? run.decisions.indexOf(run.current) : -1;
  const ids = [
    ...(open ? [open] : []),
    ...(reading ? [reading] : []),
    ...asked,
    ...[...run.decisions.slice(Math.max(i, 0)), ...run.decisions.slice(0, Math.max(i, 0))].map(
      (d) => d.threadId,
    ),
    ...run.fyi.map((f) => f.threadId),
  ];
  return (
    <RunProvider value={value}>
      <Preparer ids={ids} />
      <Housekeeping />
      <Shell>
        <ErrorBoundary
          resetKey={formatRoute(route)}
          fallback={(error, reset) => <Stopped error={error} onRetry={reset} />}
        >
          <Top key={topOf(route)} />
          <Page route={route} />
        </ErrorBoundary>
      </Shell>
    </RunProvider>
  );
}

/** Another page starts at its top. It stands before the page, so that a list can go back to its own place after. */
function Top() {
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return null;
}
const topOf = (r: Route) => (r.name === "settings" ? "settings" : formatRoute(r));

/** What the account expects of a signed-in browser, whatever is on screen. */
function Housekeeping() {
  const { ai, m, prefs } = useMailbox();
  const { cache } = useBodies();
  useTriage(ai);
  useEffect(() => cache.setPersist(prefs.cacheBodiesOnDevice), [cache, prefs.cacheBodiesOnDevice]);
  useEffect(() => {
    void m
      .registerDevice({ deviceId: deviceId(), kind: "web", name: deviceName(), appVersion: "0.0.0" })
      .catch(() => undefined);
  }, [m]);
  return null;
}

function Page({ route }: { route: Route }) {
  const { labels } = useMailbox();
  const title = titleOf(route, labels);
  useEffect(() => {
    document.title = title ? `${title}, Akatsuki` : "Akatsuki";
  }, [title]);
  switch (route.name) {
    case "mail": {
      if (route.threadId) {
        const { threadId, ...place } = route;
        const back = route.view.kind === "home" ? "/" : formatRoute(place);
        return (
          <OpenPage
            key={threadId}
            threadId={threadId}
            back={back}
            backLabel={back === "/" ? undefined : placeName(route.view, labels)}
          />
        );
      }
      return route.view.kind === "home" ? <Home /> : <MailPage route={route} />;
    }
    case "compose":
      return <LetterPage />;
    case "search":
      return route.threadId ? (
        <OpenPage
          key={route.threadId}
          threadId={route.threadId}
          back={formatRoute({ name: "search", q: route.q })}
          backLabel="the search"
        />
      ) : (
        <SearchPage q={route.q} account={route.accountId ?? null} />
      );
    case "settings":
      return <SettingsPage section={route.section} />;
    default:
      return (
        <article className="fo-stage fo-finish">
          <h1 className="fo-display">Nothing is here.</h1>
          <p className="fo-lead fo-soft">This address leads nowhere.</p>
          <p className="fo-rest__go">
            <TextAction ink underline onClick={() => navigate("/")}>
              Back to your mail
            </TextAction>
          </p>
        </article>
      );
  }
}

function titleOf(route: Route, labels: Parameters<typeof placeName>[1]): string | null {
  switch (route.name) {
    case "mail":
      return route.view.kind === "home" ? null : placeName(route.view, labels);
    case "search":
      return "Search";
    case "settings":
      return "Settings";
    case "compose":
      return "New message";
    default:
      return null;
  }
}
