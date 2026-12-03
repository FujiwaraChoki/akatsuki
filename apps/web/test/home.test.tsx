// Home (D-140): the pure helpers, and the view against the mock backend (keys, Handled with undo, the inline
// reply and "Open in composer", markdown in the HTML part).
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/app/App.tsx";
import { createMockBackend } from "../src/backend/mock/index.tsx";
import type { ThreadRow } from "../src/backend/types.ts";
import { setDraftStore } from "../src/compose/Composer.tsx";
import { draftHtml } from "../src/compose/model.ts";
import { resetSendFlow } from "../src/compose/sendFlow.ts";
import { composer } from "../src/compose/store.ts";
import { registerFeatures } from "../src/features/index.ts";
import { countSentence, greeting, type HomeItemView, mergeHome, restLine } from "../src/home/model.ts";
import { memoryStore } from "../src/lib/kv.ts";
import { BodyCache } from "../src/mail/bodyCache.ts";

registerFeatures();

const row = (id: string, over: Partial<ThreadRow> = {}): ThreadRow =>
  ({
    _id: id,
    accountId: "acc1",
    subject: `Subject ${id}`,
    snippet: "",
    participants: [],
    lastFrom: { name: "Mia Example", email: "mia@example.com" },
    lastMessageAt: 1000,
    sortAt: 1000,
    messageCount: 1,
    unreadCount: 1,
    draftCount: 0,
    hasAttachments: false,
    isBulk: false,
    labelKeys: ["sys:inbox", "sys:unread"],
    pendingOpCount: 0,
    ...over,
  }) as ThreadRow;
const item = (id: string, section: HomeItemView["section"], over: Partial<ThreadRow> = {}): HomeItemView => ({
  thread: row(id, over),
  section,
  reason: section === "reply" ? "asked" : section === "today" ? "returned" : "vip",
});

describe("home model", () => {
  it("greets by the time of day in the user's zone", () => {
    const at = Date.UTC(2026, 11, 2, 8, 0);
    expect(greeting(at, "UTC", "Sam Example")).toBe("Good morning, Sam");
    expect(greeting(at, "America/Los_Angeles")).toBe("Good evening");
    expect(greeting(Date.UTC(2026, 11, 2, 14, 0), "UTC", "Sam")).toBe("Good afternoon, Sam");
  });

  it("counts without AI", () => {
    expect(countSentence([])).toBe("Nothing needs you right now.");
    expect(countSentence([item("a", "reply")])).toBe("One person is waiting on you.");
    expect(countSentence([item("a", "reply"), item("b", "reply"), item("c", "important")])).toBe(
      "Two people are waiting on you. One important.",
    );
    expect(countSentence([item("c", "important"), item("d", "today"), item("e", "today")])).toBe(
      "One important, two back today.",
    );
  });

  it("says what else came in today, largest first", () => {
    expect(restLine({})).toBeNull();
    expect(restLine({ other: 2, updates: 23, newsletters: 1, calendar: 0 })).toBe(
      "23 updates · 2 other · 1 newsletter",
    );
  });

  it("keeps read items for the session, drops handled and answered ones, in screen order", () => {
    const me = new Set(["you@example.com"]);
    const server = [item("new", "reply", { lastMessageAt: 3000 })];
    const seen = new Map<string, HomeItemView>([
      ["read", item("read", "reply", { lastMessageAt: 2000, labelKeys: ["sys:inbox"] })],
      ["answered", item("answered", "reply", { lastFrom: { email: "you@example.com" } })],
      ["archived", item("archived", "reply", { labelKeys: [] })],
      ["snoozed", item("snoozed", "reply", { snoozedUntil: 9999 })],
      ["vip", item("vip", "important")],
    ]);
    const ids = (xs: HomeItemView[]) => xs.map((x) => x.thread._id);
    expect(ids(mergeHome(server, seen, new Set(), me))).toEqual(["read", "new", "vip"]);
    expect(ids(mergeHome(server, seen, new Set(["read"]), me))).toEqual(["new", "vip"]);
  });

  it("renders the typed body as markdown and the quote as plain text", () => {
    const md = (t: string) => `<md>${t}</md>`;
    expect(draftHtml({ body: "Hi **you**\n\n", quoted: "> *not* markdown" }, md)).toBe(
      "<md>Hi **you**</md>\n<blockquote><p>*not* markdown</p></blockquote>",
    );
    expect(draftHtml({ body: "  ", quoted: null }, md)).toBeNull();
  });
});

function setup(path = "/home") {
  const backend = createMockBackend({ signedIn: true, onboarded: true, persist: false, latencyMs: 10 });
  window.history.replaceState(null, "", path);
  render(
    <App
      backend={backend}
      syncOrigin="http://localhost:3000"
      bodyCache={new BodyCache({ store: memoryStore() })}
    />,
  );
  return { backend };
}
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
  });
const homeItems = () => document.querySelectorAll(".ak-home__item");
const cursorName = () => document.querySelector(".ak-home__item[data-cursor] .ak-home__name")?.textContent;

beforeEach(() => {
  composer.reset();
  resetSendFlow();
  setDraftStore(memoryStore());
});

describe("home view", () => {
  it("is the first screen, with sections, a count sentence and Home in the sidebar", async () => {
    setup("/");
    const home = await screen.findByRole("region", { name: "Home conversations" });
    await waitFor(() => expect(homeItems().length).toBeGreaterThan(0));
    expect(within(home).getByRole("heading", { level: 1 }).textContent).toMatch(
      /^Good (morning|afternoon|evening)/,
    );
    expect(within(home).getByRole("heading", { name: /Waiting on you/ })).toBeTruthy();
    expect(within(home).getByText(/waiting on you\./)).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Mailboxes" });
    expect(within(nav).getByRole("link", { name: /Home/ }).getAttribute("aria-current")).toBe("page");
  });

  it("e folds an item into Handled; z brings it back; Enter opens and Escape returns", async () => {
    setup();
    await waitFor(() => expect(homeItems().length).toBeGreaterThan(1));
    const before = homeItems().length;
    const first = cursorName();
    key("e");
    await waitFor(() => expect(homeItems().length).toBe(before - 1));
    expect(document.querySelector(".ak-home__handled")?.textContent).toContain("Handled 1");
    key("z");
    await waitFor(() => expect(homeItems().length).toBe(before));
    expect(document.querySelector(".ak-home__handled")).toBeNull();
    expect(cursorName()).toBe(first);
    key("Enter");
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/home\/t\//));
    key("Escape");
    await waitFor(() => expect(window.location.pathname).toBe("/home"));
  });

  it("r writes the reply inside the item; Open in composer moves it out with the text", async () => {
    setup();
    await waitFor(() => expect(homeItems().length).toBeGreaterThan(0));
    key("r");
    const dialog = await screen.findByRole("dialog", { name: "Reply" });
    expect(dialog.getAttribute("data-docked")).toBe("inline");
    expect(dialog.closest(".ak-home__item")).not.toBeNull();
    const body = within(dialog).getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
    await waitFor(() => expect(document.activeElement).toBe(body));
    act(() => {
      body.value = "Thanks **Mia**";
      body.dispatchEvent(new Event("input", { bubbles: true }));
    });
    within(dialog)
      .getByRole("button", { name: /Open in composer/ })
      .click();
    await waitFor(() => expect(dialog.getAttribute("data-docked")).not.toBe("inline"));
    expect(dialog.closest(".ak-home__item")).toBeNull();
    // Same editor, same text: nothing was remounted.
    expect(within(dialog).getByRole("textbox", { name: "Message" })).toBe(body);
  });
});
