// The web preview's side of launch.ts: the parameters come from the address, belong to the tab, and leave the address
// bar before the router reads it.
import { type DemoStorage, hasDemoParams, withoutDemoParams } from "@akatsuki/demo";

const TAB_KEY = "ak:demo";

const { pathname, search, hash } = window.location;
const asked = hasDemoParams(search);
if (asked) {
  sessionStorage.setItem(TAB_KEY, search);
  window.history.replaceState(window.history.state, "", withoutDemoParams(`${pathname}${search}${hash}`));
}
const saved = sessionStorage.getItem(TAB_KEY);
if (saved === null) sessionStorage.setItem(TAB_KEY, "");

export const launchLink = (): string | null => saved || null;
export const tabStorage: DemoStorage | null = sessionStorage;
export const resumed = !asked && saved !== null;

const SCHEME = /^\(prefers-color-scheme: (light|dark)\)$/;

/** react-native-web takes the colour scheme from this media query. */
export function forceTheme(theme: "light" | "dark"): void {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (query) => {
    const wanted = SCHEME.exec(query)?.[1];
    const list = real(wanted ? (wanted === theme ? "all" : "not all") : query);
    return list;
  };
}

/** Known to react-native-web and harmless, but its red box covers the corner of every screenshot. */
const NOISE = /^React does not recognize the `%s` prop/;
const NATIVE_ONLY = new Set(["accessibilityElementsHidden", "importantForAccessibility"]);
const report = console.error;
console.error = (...args: unknown[]) => {
  if (typeof args[0] === "string" && NOISE.test(args[0]) && NATIVE_ONLY.has(String(args[1]))) return;
  report(...args);
};
