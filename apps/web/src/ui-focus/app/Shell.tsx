// The frame around every signed-in page: the dot, three words on the right, and the run in the left margin.
import { useStore } from "@akatsuki/pilot/react";
import { type MouseEvent, type ReactNode, useLayoutEffect, useRef } from "react";
import { navigate, useRoute } from "../../app/router.tsx";
import { setAppearance, type ThemePref, useTheme } from "../../lib/theme.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { useRun } from "../data/run.ts";
import { view } from "../home/view.ts";
import { Avatar } from "../kit/Avatar.tsx";
import { Key, useAriaKeys, useKeys } from "../kit/keys.tsx";
import { Menu, type MenuEntry } from "../kit/Layer.tsx";
import { usePhone } from "../kit/phone.ts";
import { calm, leave } from "../stage/motion.ts";
import { Help } from "./Help.tsx";

export function Shell({ children }: { children: ReactNode }) {
  const mb = useMailbox();
  const route = useRoute();
  const phone = usePhone();
  const { run } = useRun();
  const { rest, reading } = useStore(view);
  const { pref } = useTheme();
  const home = route.name === "mail" && route.view.kind === "home" && !route.threadId;
  const running = home && !rest && !reading && run.current !== null;
  const finished = home && !run.current && run.fyi.length === 0;

  const goHome = () => {
    if (home && !rest && !reading) return;
    leave("back");
    view.set({ rest: false, reading: null });
    if (!home) navigate("/");
  };
  const compose = () => navigate("/compose");
  const goAll = () => navigate("/all");
  const goSettings = () => navigate("/settings");
  useKeys({
    "compose.new": compose,
    "search.open": () => navigate("/search"),
    "go.all": goAll,
    "go.home": goHome,
    "go.inbox": () => navigate("/inbox"),
    "go.starred": () => navigate("/starred"),
    "go.sent": () => navigate("/sent"),
    "go.drafts": () => navigate("/drafts"),
    "go.snoozed": () => navigate("/snoozed"),
    "go.reminders": () => navigate("/reminders"),
    "go.spam": () => navigate("/spam"),
    "go.trash": () => navigate("/trash"),
    "settings.open": goSettings,
  });
  const theme = (t: ThemePref) => () =>
    void setAppearance({ theme: t }, (patch) => mb.m.updatePrefs({ patch })).catch(() => undefined);
  const peek = {
    label: rest ? "Back to who is waiting" : "Everything else",
    onSelect: () => {
      leave(rest ? "back" : "next");
      view.set({ rest: !rest, reading: null });
    },
  };
  const account = (): MenuEntry[] => [
    ...(phone
      ? [
          { label: "All mail", onSelect: goAll },
          { label: "Search", onSelect: () => navigate("/search") },
          { label: "New message", onSelect: compose },
          ...(home && run.current ? [peek] : []),
          "rule" as const,
        ]
      : []),
    { label: "Settings", shortcut: "settings.open", onSelect: goSettings },
    ...(phone ? [] : [{ label: "Keys", shortcut: "help.shortcuts", onSelect: () => press("?") }]),
    "rule",
    { label: "Light", checked: pref === "light", onSelect: theme("light") },
    { label: "Dark", checked: pref === "dark", onSelect: theme("dark") },
    { label: "Like this device", checked: pref === "system", onSelect: theme("system") },
    "rule",
    { label: "Sign out", hint: mb.me.email, onSelect: () => void mb.backend.auth.signOut() },
  ];
  const people = (): MenuEntry[] => [
    ...run.decisions.map((d) => ({
      label: d.person.name,
      checked: d === run.current,
      onSelect: () => jump(d.threadId),
    })),
    "rule",
    peek,
  ];
  const { jump: jumpTo } = useRun();
  const jump = (id: string) => {
    if (running && id === run.current?.threadId) return;
    leave("next");
    view.set({ rest: false, reading: null });
    jumpTo(id);
    if (!home) navigate("/");
  };

  return (
    <div className="fo-app">
      <a className="fo-skip" href="#fo-main">
        Skip to the conversation
      </a>
      <header className="fo-head">
        <button
          type="button"
          className="fo-dot"
          data-calm={!finished || undefined}
          aria-label="Akatsuki, your run"
          onClick={goHome}
        >
          <span />
        </button>
        {running && run.position && run.position.total > 1 && (
          <Menu
            label="Who is waiting"
            entries={people}
            trigger={(p) => (
              <button type="button" className="fo-text fo-head__count" {...p}>
                <span className="fo-text__label">{run.position?.text}</span>
              </button>
            )}
          />
        )}
        <nav className="fo-head__nav" aria-label="Akatsuki">
          <Go
            href="/all"
            shortcut="go.all"
            current={route.name === "search" || (route.name === "mail" && route.view.kind !== "home")}
          >
            All mail
          </Go>
          <Go href="/compose" shortcut="compose.new" current={route.name === "compose"}>
            New message
          </Go>
          <Menu
            label="Menu"
            align="end"
            entries={account}
            trigger={(p) => (
              <button type="button" className="fo-me" aria-label="Menu" {...p}>
                {phone ? <span className="fo-me__lines" /> : <Avatar name={mb.me.name} email={mb.me.email} />}
              </button>
            )}
          />
        </nav>
      </header>
      {home && run.decisions.length > 0 && (
        <Margin
          current={running ? run.current!.threadId : null}
          rest={rest}
          onJump={jump}
          onRest={peek.onSelect}
        />
      )}
      {mb.offline && (
        <p className="fo-offline" role="status">
          You are offline. What you archive or put off is done when you are back.
        </p>
      )}
      <main id="fo-main" className="fo-main" tabIndex={-1}>
        {children}
      </main>
      <Help />
    </div>
  );
}

const press = (key: string) =>
  setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: key === "?" })), 120);

function Go({
  href,
  shortcut,
  current,
  children,
}: {
  href: string;
  shortcut: string;
  current: boolean;
  children: string;
}) {
  const aria = useAriaKeys(shortcut);
  return (
    <a
      className="fo-text fo-head__go"
      href={href}
      aria-current={current ? "page" : undefined}
      aria-keyshortcuts={aria}
      onClick={(e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(href);
      }}
    >
      <span className="fo-text__label">{children}</span>
      <Key id={shortcut} />
    </a>
  );
}

/** Who is waiting, as plain names. Whoever was dealt with leaves, and the others move up. */
function Margin({
  current,
  rest,
  onJump,
  onRest,
}: {
  current: string | null;
  rest: boolean;
  onJump: (id: string) => void;
  onRest: () => void;
}) {
  const { run } = useRun();
  const list = useRef<HTMLUListElement>(null);
  const tops = useRef(new Map<string, number>());
  const ids = run.decisions.map((d) => d.threadId).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ids` is what moves the names
  useLayoutEffect(() => {
    const next = new Map<string, number>();
    for (const el of list.current?.children ?? []) {
      const id = (el as HTMLElement).dataset.id!;
      const top = (el as HTMLElement).offsetTop;
      next.set(id, top);
      const was = tops.current.get(id);
      if (was !== undefined && was !== top && !calm())
        el.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], {
          duration: 280,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        });
    }
    tops.current = next;
  }, [ids]);
  const i = run.decisions.findIndex((d) => d.threadId === current);
  const following =
    current && run.decisions.length > 1 ? run.decisions[(i + 1) % run.decisions.length] : null;
  return (
    <nav className="fo-margin" aria-label="Who is waiting">
      <ul ref={list}>
        {run.decisions.map((d) => (
          <li key={d.threadId} data-id={d.threadId}>
            <button
              type="button"
              className="fo-text"
              data-ink={d.threadId === current || undefined}
              aria-current={d.threadId === current || undefined}
              onClick={() => onJump(d.threadId)}
            >
              <span className="fo-text__label">{d.person.name}</span>
              {d === following && <Key id="key:ArrowRight" />}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="fo-text fo-margin__rest" data-ink={rest || undefined} onClick={onRest}>
        <span className="fo-text__label">Everything else</span>
      </button>
    </nav>
  );
}
