// Which user interface this page shows. A build carries one (`VITE_AKATSUKI_UI=focus|page`, default the current
// one); mock builds carry all three and also take `?ui=focus|page|current`, remembered in localStorage. Every UI
// is a chunk of its own with its own stylesheets, so none of them pays for, or is styled by, another.
import type { Backend } from "./backend/types.ts";

export type UiName = "current" | "focus" | "page";

export interface UiProps {
  backend: Backend;
  /** Origin of the sync worker: the only one message images may come from (§14.4). */
  syncOrigin: string | null;
}

/** What `src/ui-*\/index.tsx` exports. */
export interface UiModule {
  mount(root: HTMLElement, props: UiProps): void;
}

declare const __AKATSUKI_MOCK__: boolean;
declare const __AKATSUKI_UI__: UiName;

export const UI_KEY = "ak:ui";
const isUi = (v: string | null): v is UiName => v === "current" || v === "focus" || v === "page";

/** `?ui=` wins and is remembered; a build made for one UI does not listen to what another one remembered. */
export function chooseUi(
  built: UiName,
  search: string,
  storage: Pick<Storage, "getItem" | "setItem">,
): UiName {
  const asked = new URLSearchParams(search).get("ui");
  if (isUi(asked)) {
    storage.setItem(UI_KEY, asked);
    return asked;
  }
  if (built !== "current") return built;
  const remembered = storage.getItem(UI_KEY);
  return isUi(remembered) ? remembered : built;
}

export function currentUi(): UiName {
  return __AKATSUKI_MOCK__
    ? chooseUi(__AKATSUKI_UI__, window.location.search, window.localStorage)
    : __AKATSUKI_UI__;
}

/**
 * One loader per UI, dropped by a production build that does not carry it. They stay separate functions on purpose:
 * written as `if (…) return import(…)` the minifier folds them into one expression, and Vite then attaches the list of
 * stylesheets to the last import only, which leaves the other UIs unstyled.
 */
const LOADERS: Partial<Record<UiName, () => Promise<UiModule>>> = {
  ...((__AKATSUKI_MOCK__ || __AKATSUKI_UI__ === "focus") && { focus: () => import("./ui-focus/index.tsx") }),
  ...((__AKATSUKI_MOCK__ || __AKATSUKI_UI__ === "page") && { page: () => import("./ui-page/index.tsx") }),
  ...((__AKATSUKI_MOCK__ || __AKATSUKI_UI__ === "current") && {
    current: () => import("./ui-current/index.tsx"),
  }),
};

export function loadUi(ui: UiName): Promise<UiModule> {
  const load = LOADERS[ui];
  if (!load) throw new Error(`This build has no "${ui}" interface.`);
  return load();
}
