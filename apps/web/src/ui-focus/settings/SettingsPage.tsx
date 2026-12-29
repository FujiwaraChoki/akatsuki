// Settings: short questions in one column, each with its answer beside it. The parts follow each other by scrolling;
// the left margin names them, and on a narrow window the title does.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { navigate } from "../../app/router.tsx";
import { useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { Icon } from "../kit/Icon.tsx";
import { Menu } from "../kit/Layer.tsx";
import { useMedia } from "../kit/phone.ts";
import { Accounts } from "./Accounts.tsx";
import { Akatsuki } from "./Akatsuki.tsx";
import { General } from "./General.tsx";
import { Labels } from "./Labels.tsx";
import { MemoryPart } from "./Memory.tsx";
import { People } from "./People.tsx";
import { Rules } from "./Rules.tsx";
import { Templates } from "./Templates.tsx";
import { Devices, Leaving, Plan } from "./You.tsx";

const PARTS = [
  { id: "general", name: "General" },
  { id: "akatsuki", name: "Akatsuki" },
  { id: "memory", name: "What it knows" },
  { id: "accounts", name: "Accounts" },
  { id: "labels", name: "Labels" },
  { id: "rules", name: "Rules" },
  { id: "templates", name: "Templates" },
  { id: "people", name: "People" },
  { id: "devices", name: "Devices" },
  { id: "plan", name: "Plan" },
  { id: "leaving", name: "Leaving" },
] as const;
type PartId = (typeof PARTS)[number]["id"];

/** Addresses the app, its mails and Stripe already use. */
const ALSO: Record<string, PartId> = {
  mail: "general",
  appearance: "general",
  shortcuts: "general",
  notifications: "general",
  ai: "akatsuki",
  identities: "accounts",
  splits: "rules",
  snippets: "templates",
  senders: "people",
  billing: "plan",
  data: "leaving",
};
export const partOf = (section: string | undefined): PartId | null =>
  section ? (PARTS.find((p) => p.id === section)?.id ?? ALSO[section] ?? null) : null;

const el = (id: PartId) => document.getElementById(`set-${id}`);

export function SettingsPage({ section }: { section?: string }) {
  const { ai, mem } = useMailbox();
  const wide = useMedia("(min-width: 1100px)");
  const page = useRef<HTMLElement>(null);
  const asked = partOf(section);
  /** The part somebody was sent to, until they scroll themselves. */
  const sent = useRef<PartId | null>(asked);
  const [at, setAt] = useState<PartId>(asked ?? "general");
  const parts = PARTS.filter((p) => p.id !== "memory" || (mem.status !== "loading" && ai.ai));

  // The address says which part. What loads above it would push it away, so it is held until the first touch.
  useLayoutEffect(() => {
    if (!asked) {
      window.scrollTo(0, 0);
      return;
    }
    const go = () => el(asked)?.scrollIntoView({ block: "start" });
    go();
    const held = new AbortController();
    const touched = new AbortController();
    sent.current = asked;
    const release = () => {
      held.abort();
      touched.abort();
      sent.current = null;
    };
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"])
      window.addEventListener(type, release, { signal: touched.signal, passive: true });
    const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(go);
    if (page.current) seen?.observe(page.current);
    const enough = setTimeout(() => held.abort(), 1500);
    held.signal.addEventListener("abort", () => seen?.disconnect());
    return () => {
      clearTimeout(enough);
      release();
    };
  }, [asked]);

  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      const top = (id: PartId) => el(id)?.getBoundingClientRect().top ?? Infinity;
      // Whoever was sent to a part is there, also when it is too short or too low to reach the top.
      const chosen = sent.current;
      if (chosen && top(chosen) >= -1 && top(chosen) < window.innerHeight * 0.6) return setAt(chosen);
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const passed = PARTS.filter((p) => top(p.id) <= window.innerHeight * 0.4);
      const now = end && window.scrollY > 0 ? PARTS.at(-1) : passed.at(-1);
      setAt(now?.id ?? "general");
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const go = (id: PartId) => {
    if (id === asked) {
      sent.current = id;
      setAt(id);
      el(id)?.scrollIntoView({ block: "start" });
    } else navigate(`/settings/${id}`, { replace: true });
    // The keyboard goes on from there.
    requestAnimationFrame(() => el(id)?.querySelector("h2")?.focus({ preventScroll: true }));
  };

  return (
    <article ref={page} className="fo-stage fo-settings">
      <header className="fo-settings__head">
        <h1 className="fo-display">
          {wide ? (
            "Settings"
          ) : (
            <Menu
              label="Parts of the settings"
              entries={parts.map((p) => ({ label: p.name, checked: p.id === at, onSelect: () => go(p.id) }))}
              trigger={(p) => (
                <button type="button" className="fo-all__title" {...p}>
                  Settings
                  <Icon name="down" width={22} height={22} />
                </button>
              )}
            />
          )}
        </h1>
      </header>
      {wide && (
        <nav className="fo-margin" aria-label="Settings">
          <ul>
            {parts.map((p) => (
              <li key={p.id}>
                <TextAction
                  ink={p.id === at}
                  aria-current={p.id === at ? "true" : undefined}
                  onClick={() => go(p.id)}
                >
                  {p.name}
                </TextAction>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <General />
      <Akatsuki />
      <MemoryPart />
      <Accounts />
      <Labels />
      <Rules />
      <Templates />
      <People />
      <Devices />
      <Plan />
      <Leaving />
    </article>
  );
}
