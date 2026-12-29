// The switch between the interfaces (src/ui.ts) and the demo a mock build opens (src/backend/mock/demo.ts).
import { SHOWCASE_NOW } from "@akatsuki/demo";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startDemo } from "../src/backend/mock/demo.ts";
import { storedTheme } from "../src/lib/theme.ts";
import { chooseUi, UI_KEY } from "../src/ui.ts";

const RealDate = Date;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.Date = RealDate;
});

describe("which UI", () => {
  it("is the current one unless something asks for another", () => {
    expect(chooseUi("current", "", localStorage)).toBe("current");
    expect(chooseUi("current", "?ui=nonsense", localStorage)).toBe("current");
  });

  it("remembers ?ui=", () => {
    expect(chooseUi("current", "?ui=focus&demo=done", localStorage)).toBe("focus");
    expect(chooseUi("current", "", localStorage)).toBe("focus");
    expect(chooseUi("current", "?ui=current", localStorage)).toBe("current");
    expect(localStorage.getItem(UI_KEY)).toBe("current");
  });

  it("is the one a dedicated build was made for", () => {
    localStorage.setItem(UI_KEY, "focus");
    expect(chooseUi("page", "", localStorage)).toBe("page");
    expect(chooseUi("page", "?ui=current", localStorage)).toBe("current");
  });
});

describe("which demo", () => {
  const go = (link: string) => window.history.replaceState(null, "", link);

  it("is the classic mailbox for the current UI, and the showcase for the others", async () => {
    expect((await startDemo("current")).store.scenario.name).toBe("classic");
    expect(Date).toBe(RealDate);
    const showcase = (await startDemo("focus")).store;
    expect(showcase.scenario.name).toBe("showcase");
    expect(showcase.me()?.email).toBe("sami@northlight.example.com");
    expect(Math.abs(Date.now() - SHOWCASE_NOW)).toBeLessThan(5000);
  });

  it("takes the state from the link, keeps it for the tab, and cleans the address", async () => {
    go("/settings?demo=onboarding&theme=dark&x=1");
    const first = (await startDemo("page")).store;
    expect(window.location.pathname + window.location.search).toBe("/settings?x=1");
    expect(storedTheme()).toBe("dark");
    expect(first.accounts).toHaveLength(0);
    first.connect("gmail", "sami@northlight.example.com");

    // The page loads again, as after the simulated OAuth redirect.
    go("/onboarding?status=pending&grant=mock-grant-google");
    const again = (await startDemo("page")).store;
    expect(again.accounts).toHaveLength(1);
    expect(window.location.search).toBe("?status=pending&grant=mock-grant-google");

    go("/?demo=onboarding");
    expect((await startDemo("page")).store.accounts).toHaveLength(0);
  });

  it("opens the showcase in the current UI on request, and leaves it with demo=classic", async () => {
    go("/?demo=empty");
    expect((await startDemo("current")).store.threads.size).toBe(0);
    go("/");
    expect((await startDemo("current")).store.scenario.name).toBe("showcase");
    go("/?demo=classic");
    expect((await startDemo("current")).store.scenario.name).toBe("classic");
  });
});
