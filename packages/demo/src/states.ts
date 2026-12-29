// The states of the showcase and how a link names them: `?demo=ai-off&theme=dark&now=14:30&instant=1`. The same
// parameters work on the web, in a deep link, in EXPO_PUBLIC_DEMO_STATE and in the iOS launch argument.

import { SHOWCASE_NOW } from "./showcase/dsl.ts";
import { doneScenario, showcaseAiSettings, showcaseScenario } from "./showcase/scenario.ts";
import type { MockOptions } from "./store.ts";
import { MockStore } from "./store.ts";

export const DEMO_STATES = [
  "ready",
  "signedout",
  "onboarding",
  "ai-off",
  "ai-consent",
  "ai-error",
  "offline",
  "loading",
  "empty",
  "done",
] as const;
export type DemoState = (typeof DEMO_STATES)[number];
export type DemoTheme = "light" | "dark" | "system";

export interface DemoParams {
  state: DemoState;
  theme?: DemoTheme;
  /** Where the fictional clock starts, ms. */
  now: number;
  /** AI answers arrive at once. */
  instant: boolean;
}

export const DEFAULT_PARAMS: DemoParams = { state: "ready", now: SHOWCASE_NOW, instant: false };
/** The parameters a demo link may carry; everything else in the link belongs to the app. */
export const DEMO_PARAM_NAMES = ["demo", "theme", "now", "instant"] as const;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
};

/** Splits "/thread/abc?demo=ai-off&x=1#top" without `URL`, which React Native only half implements. */
function split(link: string): { base: string; query: [string, string][]; hash: string } {
  const at = link.indexOf("#");
  const hash = at < 0 ? "" : link.slice(at);
  const rest = at < 0 ? link : link.slice(0, at);
  const q = rest.indexOf("?");
  const query = q < 0 ? "" : rest.slice(q + 1);
  return {
    base: q < 0 ? rest : rest.slice(0, q),
    query: query
      .split("&")
      .filter(Boolean)
      .map((p) => {
        const eq = p.indexOf("=");
        return eq < 0 ? [decode(p), ""] : [decode(p.slice(0, eq)), decode(p.slice(eq + 1))];
      }),
    hash,
  };
}

/**
 * "14:30" (on the showcase's day), "2026-12-24T08:00" (Zurich), a time with a zone, or milliseconds. Null when it is
 * none of these.
 */
export function parseNow(value: string): number | null {
  const v = value.trim();
  if (/^\d{11,}$/.test(v)) return Number(v);
  const clock = /^(\d{1,2}):(\d\d)$/.exec(v);
  if (clock) return Date.UTC(2026, 11, 23, Number(clock[1]) - 1, Number(clock[2]));
  const local = /^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d)?)?$/.test(v);
  const ms = Date.parse(local ? `${v.length === 10 ? `${v}T09:12` : v.replace(" ", "T")}+01:00` : v);
  return Number.isNaN(ms) ? null : ms;
}

const isState = (s: string): s is DemoState => (DEMO_STATES as readonly string[]).includes(s);

/** True when a link asks for a particular demo. */
export const hasDemoParams = (link: string): boolean =>
  split(link).query.some(([k]) => (DEMO_PARAM_NAMES as readonly string[]).includes(k));

/**
 * Reads the demo parameters of a link, a query string, or the name of a state alone ("ai-off"). What the link does
 * not name comes from `base`; an unknown state or time is ignored.
 */
export function parseDemoParams(link: string, base: DemoParams = DEFAULT_PARAMS): DemoParams {
  const text = link.trim();
  if (isState(text)) return { ...base, state: text };
  const get = new Map(split(text.includes("?") || !text.includes("=") ? text : `?${text}`).query);
  const state = get.get("demo") ?? "";
  const theme = get.get("theme") ?? "";
  const now = get.has("now") ? parseNow(get.get("now")!) : null;
  const instant = get.get("instant");
  const next: DemoParams = {
    state: isState(state) ? state : base.state,
    now: now ?? base.now,
    instant: instant === undefined ? base.instant : instant !== "0" && instant !== "false",
  };
  const t = theme === "light" || theme === "dark" || theme === "system" ? theme : base.theme;
  return t ? { ...next, theme: t } : next;
}

/** The link the app itself should open: without the demo's parameters. */
export function withoutDemoParams(link: string): string {
  const { base, query, hash } = split(link);
  const rest = query.filter(([k]) => !(DEMO_PARAM_NAMES as readonly string[]).includes(k));
  const q = rest.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  return `${base}${q ? `?${q}` : ""}${hash}`;
}

/** What a state means for the store. */
export function demoOptions(params: DemoParams): MockOptions {
  const { state } = params;
  const ready = state !== "signedout" && state !== "onboarding";
  return {
    scenario: state === "done" ? doneScenario : showcaseScenario,
    storageKey: "ak:demo-session",
    persistAi: true,
    gateTriage: true,
    readyAfterSignIn: true,
    plan: "active",
    latencyMs: params.instant ? 0 : 350,
    instant: params.instant,
    ...(state === "signedout" ? { signedIn: false } : { signedIn: true }),
    onboarded: ready,
    aiSettings:
      state === "onboarding" || state === "ai-consent" ? null : showcaseAiSettings(state !== "ai-off"),
    aiMode: state === "ai-error" ? "error" : "ok",
    connected: state !== "offline",
    loading: state === "loading",
    empty: state === "empty",
  };
}

export interface DemoStoreOptions extends MockOptions {
  /**
   * Continue the session in `storage` when there is one (the page was loaded again, as after an OAuth redirect).
   * Without it the state starts from the beginning.
   */
  resume?: boolean;
}

/** The store of a showcase link. `extra` wins, for tests and for a platform's own storage. */
export function createDemoStore(
  params: DemoParams = DEFAULT_PARAMS,
  extra: DemoStoreOptions = {},
): MockStore {
  const { resume, ...own } = extra;
  const options: MockOptions = { ...demoOptions(params), ...own };
  const saved = options.persist === false ? null : options.storage?.getItem(options.storageKey ?? "");
  if (resume && saved) {
    const { signedIn: _s, onboarded: _o, aiSettings: _a, ...rest } = options;
    return new MockStore(rest);
  }
  if (saved) options.storage?.setItem(options.storageKey ?? "", "");
  const store = new MockStore(options);
  if (params.theme) store.updatePrefs({ theme: params.theme });
  else store.save();
  return store;
}
