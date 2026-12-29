// Which demo a mock build opens. The current UI keeps the classic synthetic mailbox (the tests count on it); the
// new UIs, and any link with a demo parameter, open the showcase of @akatsuki/demo:
//
//   ?demo=signedout|onboarding|ai-off|ai-consent|ai-error|offline|loading|empty|done|ready
//   &theme=light|dark  &now=2026-12-23T09:12  &instant=1     and `?demo=classic` to go back
//
// The choice belongs to the tab: it survives reloads and the simulated OAuth redirect, and the parameters leave
// the address bar so that no router has to know them.
import {
  createDemoStore,
  DEFAULT_PARAMS,
  hasDemoParams,
  installDemoClock,
  parseDemoParams,
  withoutDemoParams,
} from "@akatsuki/demo";
import { wipeLocalData } from "../../lib/kv.ts";
import { applyTheme, PENDING_KEY } from "../../lib/theme.ts";
import type { UiName } from "../../ui.ts";
import type { Backend } from "../types.ts";
import { createMockBackend, type MockStore } from "./index.tsx";

/** The parameters of this tab's demo, as they came in the link. */
const TAB_KEY = "ak:demo";

export async function startDemo(ui: UiName): Promise<Backend & { store: MockStore }> {
  const { pathname, search, hash } = window.location;
  const here = `${pathname}${search}${hash}`;
  const asked = hasDemoParams(search);
  const classic = new URLSearchParams(search).get("demo") === "classic";
  if (asked) window.history.replaceState(window.history.state, "", withoutDemoParams(here));
  if (classic) sessionStorage.removeItem(TAB_KEY);
  else if (asked) sessionStorage.setItem(TAB_KEY, search);

  const saved = sessionStorage.getItem(TAB_KEY);
  if (classic || (saved === null && ui === "current")) return createMockBackend();

  // A link starts the state from its beginning; a reload goes on where the tab was.
  const resume = !asked && saved !== null;
  if (saved === null) sessionStorage.setItem(TAB_KEY, "");
  const params = saved ? parseDemoParams(saved) : DEFAULT_PARAMS;
  installDemoClock(params.now);
  if (!resume) {
    localStorage.removeItem(PENDING_KEY);
    applyTheme(params.theme ?? "system");
    // Drafts, bodies and prepared briefs of an earlier demo must not show up in this one.
    await wipeLocalData();
  }
  return createMockBackend({ store: createDemoStore(params, { storage: sessionStorage, resume }) });
}
