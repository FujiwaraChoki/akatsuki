// Home (D-140): the pure helpers, and the view against the mock backend (keys, Handled with undo, the inline
// reply and "Open in composer", markdown in the HTML part).
import type { SendOutcome } from "@akatsuki/mail-model";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
    { reactStrictMode: true },
  );
  return { backend };
}
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
  });
const homeItems = () => document.querySelectorAll(".ak-home__item");
const cursorName = () => document.querySelector(".ak-home__item[data-cursor] .ak-home__name")?.textContent;

async function replyInline() {
  await waitFor(() => expect(homeItems().length).toBeGreaterThan(0));
  key("r");
  const dialog = await screen.findByRole("dialog", { name: "Reply" });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Message" }), {
    target: { value: "Thanks" },
  });
  return dialog;
}

async function chooseReplyAction(dialog: HTMLElement, name: RegExp) {
  const user = userEvent.setup();
  await user.click(within(dialog).getByRole("button", { name: "More" }));
  await user.click(await screen.findByRole("menuitem", { name }));
}

beforeEach(() => {
  composer.reset();
  resetSendFlow();
  setDraftStore(memoryStore());
});

describe("home view", () => {
  it.each(["sent", "failed", "unknown", "pending", "cancelled"] as const)(
    "keeps a pending reply visible and only folds it after sent (outcome %s)",
    async (outcome) => {
      const { backend } = setup();
      act(() => backend.store.updatePrefs({ undoSendSeconds: 0 }));
      backend.worker.send = async () => ({ sendId: "s1" as never, state: "due", sendAt: Date.now() });
      let finish: ((state: SendOutcome) => void) | undefined;
      backend.sendOutcome = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      const dialog = await replyInline();
      const before = homeItems().length;
      fireEvent.click(within(dialog).getByRole("button", { name: /^Send(?! later)/ }));
      await waitFor(() => expect(finish).toBeDefined());
      expect(homeItems()).toHaveLength(before);
      expect(document.querySelector(".ak-home__handled")).toBeNull();
      await act(async () => finish!(outcome));
      await waitFor(() => expect(composer.get().sends).toHaveLength(0));
      if (outcome === "sent") {
        expect(document.querySelector(".ak-home__handled")?.textContent).toContain("Replied");
        expect(document.querySelector(".ak-home__handled button")).toBeNull();
        expect(homeItems()).toHaveLength(before - 1);
      } else {
        expect(homeItems()).toHaveLength(before);
        expect(document.querySelector(".ak-home__handled")).toBeNull();
      }
    },
  );

  it("restores a scheduled reply cancelled elsewhere without opening a draft", async () => {
    const { backend } = setup();
    const dialog = await replyInline();
    const before = homeItems().length;
    await chooseReplyAction(dialog, /^Send later/);
    const picker = await screen.findByRole("dialog", { name: "Send later" });
    fireEvent.keyDown(within(picker).getByRole("textbox"), { key: "1" });
    await waitFor(() =>
      expect(document.querySelector(".ak-home__handled")?.textContent).toContain("Scheduled"),
    );
    expect(homeItems()).toHaveLength(before - 1);
    expect(document.querySelector(".ak-home__handled button")?.textContent).toContain("Undo");
    const id = backend.store.extras.sends[0]!.clientSendId;
    act(() => {
      backend.store.extras.cancelSend(id);
    });
    await waitFor(() => expect(homeItems()).toHaveLength(before));
    expect(document.querySelector(".ak-home__handled")).toBeNull();
    expect(composer.get().draft).toBeNull();
  });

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

  it("Undo in the notification restores the conversation on Home too", async () => {
    setup();
    await waitFor(() => expect(homeItems().length).toBeGreaterThan(1));
    const before = homeItems().length;
    const first = cursorName();
    key("e");
    await waitFor(() => expect(homeItems().length).toBe(before - 1));
    const notifications = screen.getByRole("region", { name: "Notifications" });
    fireEvent.click(within(notifications).getByRole("button", { name: /Undo/ }));
    await waitFor(() => expect(homeItems().length).toBe(before));
    expect(document.querySelector(".ak-home__handled")).toBeNull();
    expect(cursorName()).toBe(first);
  });

  it("r writes an inline reply that can be expanded and saved without losing the text", async () => {
    const { backend } = setup();
    await waitFor(() => expect(homeItems().length).toBeGreaterThan(0));
    key("r");
    const dialog = await screen.findByRole("dialog", { name: "Reply" });
    expect(dialog.getAttribute("data-docked")).toBe("inline");
    expect(dialog.closest(".ak-home__item")).not.toBeNull();
    const body = within(dialog).getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
    await waitFor(() => expect(document.activeElement).toBe(body));
    fireEvent.change(body, { target: { value: "Thanks **Mia**" } });
    await chooseReplyAction(dialog, /^Open in composer/);
    await waitFor(() => expect(dialog.getAttribute("data-docked")).not.toBe("inline"));
    expect(dialog.closest(".ak-home__item")).toBeNull();
    // Same editor, same text: nothing was remounted.
    expect(within(dialog).getByRole("textbox", { name: "Message" })).toBe(body);
    expect(body.value).toBe("Thanks **Mia**");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(backend.store.extras.drafts.size).toBe(1));
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Home conversations" }));
    expect([...backend.store.extras.drafts.values()][0]?.content.text).toMatch(/^Thanks \*\*Mia\*\*/);
  });
});
