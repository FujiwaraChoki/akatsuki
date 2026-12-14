// Part 2 in the app, against the mock backend: compose from the keyboard, undo-send with z, reply with r,
// snippets with variables, reminders, settings (read-receipt warning, keymap, splits, AI consent) and an AI
// summary through the managed path, all with no network.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { resetBriefs } from "../src/ai/Brief.tsx";
import { setKeyStore } from "../src/ai/keyStore.ts";
import { resetDeviceIdentity } from "../src/ai/memory.ts";
import { App } from "../src/app/App.tsx";
import { createMockBackend } from "../src/backend/mock/index.tsx";
import { draftStore, setDraftStore } from "../src/compose/Composer.tsx";
import { AUTOSAVE_MS } from "../src/compose/saver.ts";
import { resetSendFlow } from "../src/compose/sendFlow.ts";
import { composer } from "../src/compose/store.ts";
import { registerFeatures } from "../src/features/index.ts";
import { memoryStore } from "../src/lib/kv.ts";
import { BodyCache } from "../src/mail/bodyCache.ts";

registerFeatures();

function setup(path = "/inbox", opts: { plan?: "trialing" | "none" | "selfhost"; onboarded?: boolean } = {}) {
  const backend = createMockBackend({
    signedIn: true,
    onboarded: opts.onboarded ?? true,
    persist: false,
    latencyMs: 10,
    ...(opts.plan && { plan: opts.plan }),
  });
  window.history.replaceState(null, "", path);
  const user = userEvent.setup();
  const utils = render(
    <App
      backend={backend}
      syncOrigin="http://localhost:3000"
      bodyCache={new BodyCache({ store: memoryStore() })}
    />,
  );
  return { backend, user, ...utils };
}

const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
  });
/** Keys pressed inside a focused field (the composer listens on window, like the shell). */
const keyIn = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
  });

beforeEach(() => {
  resetDeviceIdentity();
  resetBriefs();
  setKeyStore(null);
  composer.reset();
  resetSendFlow();
  setDraftStore(memoryStore());
});

describe("compose", () => {
  it("keeps focus on Subject when a mailbox update arrives after adding a recipient", async () => {
    const { backend } = setup();
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("c");
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    const to = within(dialog).getByRole("combobox", { name: "To" });
    const subject = within(dialog).getByLabelText("Subject");
    await waitFor(() => expect(document.activeElement).toBe(to));
    fireEvent.change(to, { target: { value: "lena@example.org" } });
    act(() => subject.focus());
    act(() => backend.store.emit());
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    expect(document.activeElement).toBe(subject);
  });

  it("c opens the composer; Ctrl+Enter sends with Undo; z brings the draft back", async () => {
    const { user, backend } = setup();
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("c");
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    const to = within(dialog).getByRole("combobox", { name: "To" });
    await waitFor(() => expect(document.activeElement).toBe(to));
    await user.type(to, "lena@example.org,");
    expect(within(dialog).getByRole("button", { name: "Remove lena@example.org" })).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Subject"), "Offsite photos");
    await user.type(within(dialog).getByLabelText("Message"), "Here they are.");
    keyIn(within(dialog).getByLabelText("Message"), "Enter", { ctrlKey: true });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New message" })).toBeNull());
    expect(await screen.findByText("Sending…")).toBeTruthy();
    await waitFor(() => expect(backend.store.extras.sends.some((s) => s.state === "scheduled")).toBe(true));
    key("z");
    expect(await screen.findByText("Sending cancelled.")).toBeTruthy();
    const back = await screen.findByRole("dialog", { name: "New message" });
    expect((within(back).getByLabelText("Subject") as HTMLInputElement).value).toBe("Offsite photos");
    expect((within(back).getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Here they are.");
    expect(backend.store.extras.sends.find((s) => s.preview.subject === "Offsite photos")?.state).toBe(
      "cancelled",
    );
  });

  it("explains what is missing instead of sending", async () => {
    const { user } = setup();
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("c");
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    await user.click(within(dialog).getByRole("button", { name: /^Send(?! later)/ }));
    expect(within(dialog).getByRole("alert").textContent).toBe("Add at least one recipient.");
  });

  it("r replies with the sender, the Re: subject and the quote; snippets fill variables", async () => {
    const { user, backend } = setup();
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("j");
    key("Enter");
    await screen.findByRole("article");
    key("r");
    const dialog = await screen.findByRole("dialog", { name: "Reply" });
    expect(within(dialog).queryByRole("textbox", { name: "Subject" })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: /^Reply options/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit recipients" }));
    expect((within(dialog).getByLabelText("Subject") as HTMLInputElement).value).toMatch(/^Re: /);
    expect(within(dialog).getAllByRole("button", { name: /^Remove / }).length).toBeGreaterThan(0);
    await within(dialog).findByRole("button", { name: "Show quoted text" });
    // Snippet by shortcut: ;thx then Tab.
    const body = within(dialog).getByLabelText("Message") as HTMLTextAreaElement;
    await user.type(body, ";thx");
    fireEvent.keyDown(body, { key: "Tab" });
    await waitFor(() =>
      expect(body.value).toMatch(/^Thanks \w+, I will review this and get back to you by \w+day\.$/),
    );
    expect(backend.store.extras.snippets.find((s) => s.shortcut === "thx")?.useCount).toBe(4);
  });

  it("changes reply mode in place, keeping the text and updating the recipients and quoted message", async () => {
    const { user, backend } = setup();
    const thread = [...backend.store.threads.values()].find((t) => t.failsOnArchive)!;
    const last = thread.messages.at(-1)!;
    const cc = { email: "bea@example.com" };
    last.cc = [cc];
    await user.click(await screen.findByRole("option", { name: /Shared folder moved/ }));
    const respond = await screen.findByRole("group", { name: "Respond" });
    await user.click(within(respond).getByRole("button", { name: "Write a reply" }));
    const dialog = await screen.findByRole("dialog", { name: "Reply" });
    const body = within(dialog).getByLabelText<HTMLTextAreaElement>("Message");
    await waitFor(() => expect(document.activeElement).toBe(body));
    await user.keyboard("Here is the update.");
    const id = composer.get().draft?.clientDraftId;
    expect(composer.get().draft?.cc).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: /^Reply options/ }));
    await user.click(await screen.findByRole("menuitem", { name: /^Reply all/ }));
    await screen.findByRole("dialog", { name: "Reply all" });
    expect(composer.get().draft).toMatchObject({
      clientDraftId: id,
      body: "Here is the update.",
      cc: [cc],
      inReplyToMessageId: last._id,
    });

    await user.click(within(dialog).getByRole("button", { name: /^Reply options/ }));
    await user.click(await screen.findByRole("menuitem", { name: /^Forward/ }));
    const forward = await screen.findByRole("dialog", { name: "Forward" });
    expect(within(forward).getByLabelText<HTMLTextAreaElement>("Message").value).toBe("Here is the update.");
    await waitFor(() =>
      expect(composer.get().draft).toMatchObject({
        clientDraftId: id,
        to: [],
        cc: [],
        subject: expect.stringMatching(/^Fwd: /),
        forwardOfMessageId: last._id,
        quoted: expect.stringContaining("Forwarded message"),
      }),
    );
    expect(composer.get().draft?.inReplyToMessageId).toBeUndefined();
    expect(backend.store.extras.sends).toHaveLength(0);
  });

  it("autosaves to the provider draft after 2 s", async () => {
    const { user, backend } = setup();
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("c");
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    await user.type(within(dialog).getByLabelText("Subject"), "Plan");
    await waitFor(() => expect(within(dialog).getByText("Draft saved")).toBeTruthy(), { timeout: 4000 });
    const saved = [...backend.store.extras.drafts.values()][0];
    expect(saved?.meta.subject).toBe("Plan");
    expect(saved?.meta.version).toBe(1);
  });
});

describe("compose with AI", () => {
  const withAi = (backend: ReturnType<typeof setup>["backend"]) =>
    act(() => {
      backend.store.extras.saveAi({
        profiles: [
          {
            profileId: "11111111-1111-4111-8111-111111111111",
            label: "Akatsuki AI",
            kind: "akatsuki",
            models: {},
            keyOnDevices: [],
          },
        ],
        routes: [{ feature: "default", profileId: "11111111-1111-4111-8111-111111111111", enabled: true }],
        consent: { grantedAt: 1, version: 1, autoTriage: false, syncVoiceProfile: false },
      });
    });

  it("uses saved details after learning and repairs a model's placeholder before saving the draft", async () => {
    const { user, backend } = setup("/settings/ai");
    await user.type(await screen.findByLabelText("Your name"), "Sam");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    await screen.findByText("Name saved.");
    await user.type(await screen.findByLabelText("About you"), "I run a studio.");
    await user.type(screen.getByLabelText("Writing style"), "Keep it warm.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Memory saved.");
    expect(backend.store.extras.aiRequests).toHaveLength(0);
    withAi(backend);
    await waitFor(() => expect(backend.store.extras.vaultMemory?.rev).toBe(2));
    key("Escape");
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    const stream = backend.api.streamFeature;
    let context = "";
    backend.api.streamFeature = async function* (feature, request, signal) {
      if (feature !== "write") return yield* stream(feature, request, signal);
      context = String(request.vars.context);
      yield {
        event: "done",
        data: {
          text: "Sounds good.\n\nThanks,\n[Name]",
          object: null,
          usage: { inputTokens: 1, outputTokens: 1 },
          finishReason: "stop",
        },
      };
    };
    key("c");
    const dialog = within(await screen.findByRole("dialog", { name: "New message" }));
    keyIn(dialog.getByRole("combobox", { name: "To" }), "j", { ctrlKey: true });
    await user.type(await dialog.findByRole("textbox", { name: "Write with AI" }), "say yes{Enter}");
    await waitFor(() =>
      expect(dialog.getByLabelText<HTMLTextAreaElement>("Message").value).toBe(
        "Sounds good.\n\nThanks,\nSam",
      ),
    );
    expect(context).toContain("Name: Sam");
    expect(context).toContain("About: I run a studio.");
    expect(context).toContain("Writing style: Keep it warm.");
  });

  it("Ctrl+J opens a single instruction field, with undo after writing", async () => {
    const { user, backend } = setup();
    withAi(backend);
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("c");
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    keyIn(within(dialog).getByRole("combobox", { name: "To" }), "j", { ctrlKey: true });
    const instruction = await within(dialog).findByRole("textbox", { name: "Write with AI" });
    expect(within(dialog).queryByText(/not stored/i)).toBeNull();
    const write = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Write" });
    expect(write.disabled).toBe(true);
    await user.type(instruction, "say yes");
    await waitFor(() => expect(write.disabled).toBe(false));
    await user.keyboard("{Enter}");
    const body = within(dialog).getByLabelText("Message") as HTMLTextAreaElement;
    await waitFor(() =>
      expect(body.value).toBe(
        "Thanks for the update. That works for me; let's go ahead as planned and check in on Friday.",
      ),
    );
    // The instruction field is gone: the body has the keyboard, caret at the end, so Ctrl+Enter sends next.
    await waitFor(() => expect(document.activeElement).toBe(body));
    expect(body.selectionStart).toBe(body.value.length);
    await user.click(within(dialog).getByRole("button", { name: "Undo AI change" }));
    expect(body.value).toBe("");
  });

  it("Reply all keeps the prompt out of drafts and sends only after review", async () => {
    const { user, backend } = setup();
    withAi(backend);
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    await screen.findByRole("article");
    key("a");
    const reply = within(await screen.findByRole("dialog", { name: "Reply all" }));
    const prompt = await reply.findByRole("textbox", { name: "Write with AI" });
    await waitFor(() => expect(document.activeElement).toBe(prompt));
    const instruction = "Politely decline the invitation";
    await user.keyboard(instruction);
    keyIn(prompt, "L", { ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("dialog", { name: "Send later" })).toBeNull();
    // Allow both the device and provider autosave intervals to elapse.
    await act(() => new Promise((resolve) => setTimeout(resolve, AUTOSAVE_MS + 50)));
    expect(composer.get().draft?.body).toBe("");
    expect(await draftStore().entries()).toEqual([]);
    expect(backend.store.extras.drafts.size).toBe(0);
    expect(backend.store.extras.aiRequests.some((r) => r.feature === "write")).toBe(false);

    await user.keyboard("{Enter}");
    const body = await reply.findByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
    await waitFor(() => expect(document.activeElement).toBe(body));
    expect(body.value).toMatch(/^Thanks for thinking of me/);
    expect(backend.store.extras.aiRequests.find((r) => r.feature === "write")?.vars).toMatchObject({
      instruction,
      transcript: expect.stringMatching(/\S/),
      draft: null,
    });
    expect(backend.store.extras.sends).toHaveLength(0);
    // Holding the generation shortcut across the focus change must not send the draft.
    keyIn(body, "Enter", { ctrlKey: true, repeat: true });
    expect(composer.get().sends).toHaveLength(0);
    const reviewed = `${body.value} See you soon.`;
    await user.keyboard(" See you soon.");
    expect(body.value).toBe(reviewed);
    keyIn(body, "Enter", { ctrlKey: true });
    await waitFor(() => expect(backend.store.extras.sends).toHaveLength(1));
    expect(composer.get().sends[0]?.draft.body).toBe(reviewed);
  });

  it("keeps the prompt editable when the model returns an empty draft", async () => {
    const { user, backend } = setup();
    withAi(backend);
    const stream = backend.api.streamFeature;
    backend.api.streamFeature = async function* (feature, request, signal) {
      if (feature !== "write") return yield* stream(feature, request, signal);
      yield {
        event: "done",
        data: {
          text: " ",
          object: null,
          usage: { inputTokens: 1, outputTokens: 0 },
          finishReason: "stop",
        },
      };
    };
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    await screen.findByRole("article");
    key("r");
    const reply = within(await screen.findByRole("dialog", { name: "Reply" }));
    const prompt = await reply.findByRole<HTMLTextAreaElement>("textbox", { name: "Write with AI" });
    await user.type(prompt, "Ask about Thursday{Enter}");
    await reply.findByText("No draft was returned. Try again.");
    expect(prompt.value).toBe("Ask about Thursday");
    expect(prompt.readOnly).toBe(false);
    expect(composer.get().draft?.body).toBe("");
    expect(reply.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("manual replies, saved drafts and forwards still open directly in the editor", async () => {
    const { user, backend } = setup();
    withAi(backend);
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    const respond = within(await screen.findByRole("group", { name: "Respond" }));
    await user.click(await respond.findByRole("button", { name: "Write manually" }));
    const body = await respond.findByRole("textbox", { name: "Message" });
    await waitFor(() => expect(document.activeElement).toBe(body));
    await user.keyboard("My own answer.{Escape}");
    await waitFor(() => expect(backend.store.extras.drafts.size).toBe(1));
    const saved = (await draftStore().entries())[0]![1];
    act(() => composer.open(saved));
    const restored = await respond.findByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
    expect(restored.value).toBe("My own answer.");
    expect(respond.queryByRole("textbox", { name: "Write with AI" })).toBeNull();
    keyIn(restored, "Escape");
    await waitFor(() => expect(composer.get().draft).toBeNull());
    key("f");
    const forward = within(await screen.findByRole("dialog", { name: "Forward" }));
    expect(forward.getByRole("textbox", { name: "Message" })).toBeTruthy();
    expect(forward.queryByRole("textbox", { name: "Write with AI" })).toBeNull();
  });

  it("a suggested reply goes into the reply already open on the thread, which keeps the keyboard", async () => {
    const { user, backend } = setup();
    withAi(backend);
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    // A conversation whose newest message is someone else's: only those get reply suggestions.
    await user.click((await screen.findAllByRole("option", { name: /Jun Tanaka/ }))[0]!);
    await screen.findByRole("article");
    key("r");
    const dialog = await screen.findByRole("dialog", { name: "Reply" });
    await user.click(within(dialog).getByRole("button", { name: "Write manually" }));
    const body = within(dialog).getByLabelText<HTMLTextAreaElement>("Message");
    await waitFor(() => expect(document.activeElement).toBe(body));
    await user.keyboard("Hi Lena, ");
    expect(within(dialog).getByRole("button", { name: /^Write with AI/ })).toBeTruthy();
    // This account is on the older consent, so the conversation is prepared on request (D-143).
    await user.click(await screen.findByRole("button", { name: /^Prepare/ }));
    // The label can stream in before the reply is complete and its shortcut is active.
    const suggestion = await screen.findByRole<HTMLButtonElement>(
      "button",
      { name: /Sounds good/ },
      { timeout: 4000 },
    );
    await waitFor(() => expect(suggestion.disabled).toBe(false));
    // 1, 2, 3 work while the docked composer is open (it is a dialog, but not a modal one).
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    key("1");
    await waitFor(() =>
      expect(body.value).toBe("Hi Lena, Sounds good, thanks. I'll take a look before Friday."),
    );
    expect(screen.getAllByRole("dialog", { name: "Reply" })).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(body));
  });

  it("rewrites the selection shorter", async () => {
    const { user, backend } = setup();
    withAi(backend);
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("c");
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    const body = within(dialog).getByLabelText("Message") as HTMLTextAreaElement;
    await user.type(body, "First sentence here. Second one is long.");
    await user.click(within(dialog).getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Rewrite/ }));
    await user.click(within(dialog).getByRole("button", { name: "Shorter" }));
    await waitFor(() => expect(body.value).toBe("First sentence here."));
  });

  it("an untouched reply closed with Escape leaves no draft", async () => {
    const { backend } = setup();
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    await screen.findByRole("article");
    key("r");
    const dialog = await screen.findByRole("dialog", { name: "Reply" });
    keyIn(within(dialog).getByLabelText("Message"), "Escape");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Reply" })).toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(backend.store.extras.drafts.size).toBe(0);
  });
});

describe("reminders", () => {
  it("Shift+H sets a natural-language reminder that only fires without a reply", async () => {
    const { user, backend } = setup();
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    await screen.findByRole("article");
    key("H", { shiftKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Remind me" });
    await user.type(within(dialog).getByLabelText("When"), "next week");
    await user.type(within(dialog).getByLabelText("Note (optional)"), "Chase the contract");
    await user.click(within(dialog).getByRole("button", { name: "Set reminder" }));
    expect(await screen.findByText(/^Reminder set for .*, if nobody replies\.$/)).toBeTruthy();
    const timer = backend.store.timers.find((t) => t.kind === "reminder");
    expect(timer?.condition).toBe("if_no_reply");
    expect(await screen.findByText(/^Reminder .*, if nobody replies: Chase the contract$/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel reminder" }));
    await waitFor(() => expect(backend.store.timers.some((t) => t.kind === "reminder")).toBe(false));
  });
});

describe("settings", () => {
  it("read receipts need the warning acknowledged", async () => {
    const { user, backend } = setup("/settings/mail");
    const sw = await screen.findByRole("switch", { name: "Read receipts" });
    await user.click(sw);
    const warning = screen.getByRole("alertdialog", { name: "Before you turn on read receipts" });
    expect(warning.textContent).toContain("Apple Mail Privacy Protection");
    const on = within(warning).getByRole("button", { name: "Turn on read receipts" }) as HTMLButtonElement;
    expect(on.disabled).toBe(true);
    await user.click(within(warning).getByRole("checkbox"));
    await user.click(on);
    await waitFor(() => expect(backend.store.me()?.profile.prefs.readReceipts.enabled).toBe(true));
    expect(backend.store.me()?.profile.prefs.readReceipts.warningAcknowledgedAt).toBeGreaterThan(0);
  });

  it("switches to the Gmail keymap", async () => {
    const { user, backend } = setup("/settings/shortcuts");
    await user.click(await screen.findByRole("radio", { name: "Gmail" }));
    await waitFor(() => expect(backend.store.me()?.profile.prefs.keymap).toBe("gmail"));
  });

  it("creates a split with structured conditions and reorders it", async () => {
    const { user, backend } = setup("/settings/splits");
    await user.click(await screen.findByRole("button", { name: "New split" }));
    await user.type(screen.getByLabelText("Name"), "Shop");
    await user.selectOptions(screen.getByLabelText("Condition 1 field"), "from_domain");
    await user.type(screen.getByLabelText("Condition 1 value"), "Shop.Example.net");
    await user.click(screen.getByRole("button", { name: "Save split" }));
    await waitFor(() => expect(backend.store.splits.some((s) => s.name === "Shop")).toBe(true));
    expect(backend.store.splits.find((s) => s.name === "Shop")?.rule).toEqual({
      match: "all",
      conds: [{ f: "from_domain", eq: "shop.example.net" }],
    });
    await user.click(await screen.findByRole("button", { name: "Move Shop up" }));
    await waitFor(() =>
      expect([...backend.store.splits].sort((a, b) => a.order - b.order).map((s) => s.name)).toEqual([
        "VIP",
        "Shop",
        "News",
      ]),
    );
  });

  it("Escape leaves settings for the inbox", async () => {
    setup("/settings/appearance");
    await screen.findByRole("heading", { name: "Appearance" });
    key("Escape");
    await waitFor(() => expect(window.location.pathname).toBe("/inbox"));
  });

  it("new hosted users start the trial right after Welcome, and cannot skip it (D-142)", async () => {
    setup("/", { plan: "none", onboarded: false });
    expect(await screen.findByRole("heading", { name: "Welcome to Akatsuki." })).toBeTruthy();
    key("Enter");
    expect(await screen.findByRole("heading", { name: "Start your trial." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start 14-day free trial" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Setup" }).textContent).toMatch(
      /Welcome.*Trial.*Profile.*Keys.*Mailbox.*Ready/,
    );
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});

describe("AI", () => {
  it("keeps the default provider visible and lets a single feature use a different model", async () => {
    const { user, backend } = setup("/settings/ai");
    await user.click(await screen.findByRole("button", { name: "Use Akatsuki AI" }));
    await screen.findByRole("combobox", { name: "Default provider" });
    expect(screen.queryByLabelText("Default model")).toBeNull();
    const customize = screen.getByText("Customize by feature");
    expect(customize.closest("details")?.open).toBe(false);
    await user.selectOptions(screen.getByLabelText("Add a provider"), "ollama");
    await user.type(screen.getByLabelText("Model"), "llama3.2");
    await user.click(screen.getByRole("button", { name: "Add provider" }));
    await screen.findByText("Ollama (local) added.");
    await user.click(customize);
    const briefProvider = screen.getByLabelText("Conversation briefs provider");
    await user.selectOptions(briefProvider, "Ollama (local)");
    const model = await screen.findByLabelText("Conversation briefs model");
    await user.type(model, "other-model");
    await user.tab();
    const routes = () => backend.store.extras.aiSettings?.routes;
    await waitFor(() =>
      expect(routes()?.find((r) => r.feature === "thread_brief")?.model).toBe("other-model"),
    );
    expect(screen.getByRole("row", { name: /Conversation briefs Stays on this device/ })).toBeTruthy();
    await user.selectOptions(briefProvider, "");
    await waitFor(() => expect(routes()?.map((r) => r.feature)).toEqual(["default"]));
    expect(screen.queryByLabelText("Conversation briefs model")).toBeNull();
    expect(backend.store.extras.aiSettings?.consent.grantedAt).toBeUndefined();
  });

  const PROFILE = "11111111-1111-4111-8111-111111111111";
  const aiOn = (backend: ReturnType<typeof setup>["backend"], consent: Record<string, unknown> = {}) =>
    act(() => {
      backend.store.extras.saveAi({
        profiles: [
          { profileId: PROFILE, label: "Akatsuki AI", kind: "akatsuki", models: {}, keyOnDevices: [] },
        ],
        routes: [{ feature: "default", profileId: PROFILE, enabled: true }],
        consent: { grantedAt: 1, version: 2, autoTriage: false, syncVoiceProfile: false, ...consent },
      });
    });
  /** Marks every conversation the way triage would. */
  const triageAll = (backend: ReturnType<typeof setup>["backend"], category: string, needsReply: boolean) =>
    act(() => {
      for (const t of backend.store.threads.values()) {
        t.row = { ...t.row, triage: { category, needsReply } as never };
        // The newest message is someone else's, so there is something to answer.
        const last = t.messages[t.messages.length - 1];
        if (last) t.messages[t.messages.length - 1] = { ...last, isOutbound: false };
      }
      backend.store.emit();
    });
  const briefs = (backend: ReturnType<typeof setup>["backend"]) =>
    backend.store.extras.aiRequests.filter((r) => r.feature === "thread_brief");
  const TLDR = "They want your review of the attached notes before Friday's meeting.";

  it("nothing runs before consent; after it, opening a conversation prepares it and a reply fills the draft", async () => {
    const { user, backend } = setup("/settings/ai");
    await user.click(await screen.findByRole("button", { name: "Turn on AI features" }));
    await user.click(await screen.findByRole("button", { name: "Use Akatsuki AI" }));
    await screen.findByText("Akatsuki AI added.");
    expect(backend.store.extras.aiSettings?.consent).toMatchObject({ version: 2, proactive: true });
    expect(briefs(backend)).toHaveLength(0);
    key("Escape");
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    triageAll(backend, "important", true);
    key("Enter");
    await screen.findByRole("article");
    // No button: the brief is there by itself, with where the data went.
    expect(await screen.findByText(TLDR, {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("Asked of you")).toBeTruthy();
    expect(screen.getByText(/Brief · Akatsuki · Not stored/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Prepare/ })).toBeNull();
    // One request, carrying who the user is.
    expect(briefs(backend)).toHaveLength(1);
    expect(String(briefs(backend)[0]!.vars.context)).toMatch(/^Name: /);
    expect(briefs(backend)[0]!.vars.replies).toBe("yes");
    // 2 puts the second reply in the draft; nothing is sent.
    await screen.findByRole("button", { name: /Need more time/ });
    key("2");
    const reply = await screen.findByRole("dialog", { name: "Reply" });
    await waitFor(() =>
      expect((within(reply).getByLabelText("Message") as HTMLTextAreaElement).value).toBe(
        "Thanks. Could we push this to early next week? I need a bit more time.",
      ),
    );
    expect(backend.store.extras.sends).toHaveLength(0);
  });

  it("a newsletter is not sent anywhere", async () => {
    const { backend } = setup("/inbox");
    aiOn(backend);
    triageAll(backend, "newsletters", false);
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    await screen.findByRole("article");
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(briefs(backend)).toHaveLength(0);
    expect(screen.queryByText(TLDR)).toBeNull();
  });

  it("with automatic preparation off, Prepare (or Shift S) runs the same brief on request", async () => {
    const { backend } = setup("/inbox");
    aiOn(backend, { proactive: false });
    triageAll(backend, "important", true);
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    await screen.findByRole("article");
    expect(await screen.findByRole("button", { name: /Prepare/ })).toBeTruthy();
    expect(
      (await screen.findAllByText("Sent to Akatsuki for processing, not stored")).length,
    ).toBeGreaterThan(0);
    await act(() => new Promise((r) => setTimeout(r, 300)));
    expect(briefs(backend)).toHaveLength(0);
    key("S", { shiftKey: true });
    expect(await screen.findByText(TLDR, {}, { timeout: 4000 })).toBeTruthy();
    expect(briefs(backend)).toHaveLength(1);
  });

  it("someone who consented before is asked once, in place, before conversations are prepared", async () => {
    const { user, backend } = setup("/inbox");
    aiOn(backend, { version: 1 });
    triageAll(backend, "important", true);
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    await screen.findByRole("article");
    await screen.findByText(/Akatsuki can prepare each conversation as you open it/);
    expect(briefs(backend)).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByText(TLDR, {}, { timeout: 4000 })).toBeTruthy();
    expect(backend.store.extras.aiSettings?.consent).toMatchObject({ version: 2, proactive: true });
  });

  it("memory: what Akatsuki remembers is editable, leaves the device only encrypted, and can be forgotten", async () => {
    const { user, backend } = setup("/settings/ai");
    aiOn(backend);
    const about = (await screen.findByLabelText("About you")) as HTMLTextAreaElement;
    // In the background it has already learned from the sent mail (once), from samples of the user's own text.
    await waitFor(() => expect(about.value).toBe("Works with a small team; writes in English."), {
      timeout: 4000,
    });
    const learned = backend.store.extras.aiRequests.filter((r) => r.feature === "learn");
    expect(learned).toHaveLength(1);
    expect(String(learned[0]!.vars.evidence)).toMatch(/^Sample 1\nTo: /);
    await user.clear(about);
    await user.type(about, "Runs operations at a design studio.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Memory saved.");
    const x = backend.store.extras;
    await waitFor(() => expect(x.vaultMemory).not.toBeNull());
    // The server holds a public key, a wrapped key and ciphertext: no word of the memory.
    const server = JSON.stringify([x.vaultMemory, x.vaultDevices]);
    expect(server).not.toContain("operations");
    expect(server).not.toContain("design studio");
    expect(x.vaultDevices).toHaveLength(1);
    expect(x.vaultDevices[0]!.wrappedKey).toBeTruthy();
    // It reads back through the key on this device.
    await waitFor(() =>
      expect((screen.getByLabelText("About you") as HTMLTextAreaElement).value).toBe(
        "Runs operations at a design studio.",
      ),
    );
    await user.click(screen.getByRole("button", { name: "Show recovery code" }));
    expect(screen.getByTestId("recovery-code").textContent).toMatch(/^([0-9A-Z]{5}-){10}[0-9A-Z]{5}$/);
    await user.click(screen.getByRole("button", { name: "Forget everything" }));
    await user.click(screen.getByRole("button", { name: "Forget on every device" }));
    await screen.findByText("Akatsuki forgot everything about you.");
    expect(x.vaultMemory).toBeNull();
    expect(x.vaultDevices).toHaveLength(0);
    await waitFor(() => expect((screen.getByLabelText("About you") as HTMLTextAreaElement).value).toBe(""));
  });

  it("without consent the thread says nothing about AI until asked, then offers the settings link", async () => {
    setup("/inbox");
    await screen.findByRole("listbox", { name: /Inbox conversations/ });
    key("Enter");
    await screen.findByRole("article");
    expect(screen.queryByRole("region", { name: "AI" })).toBeNull();
    expect(screen.queryByText(/AI is off\. Turn it on in Settings, AI\./)).toBeNull();
    // Shift+S says so (a toast with a way there), instead of doing nothing.
    key("S", { shiftKey: true });
    const toast = await screen.findByRole("button", { name: "Open AI settings" });
    expect(screen.getAllByText(/AI is off\. Turn it on in Settings, AI\./).length).toBe(1);
    await act(async () => toast.click());
    await waitFor(() => expect(window.location.pathname).toBe("/settings/ai"));
  });
});
