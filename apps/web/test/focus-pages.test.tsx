// Focus beyond the run: getting in, the lists, search and settings. What would hurt if it broke: a wrong code that
// says nothing, mail read without consent, a bulk action that cannot be taken back, an account deleted by accident.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { navigate } from "../src/app/router.tsx";
import { startDemo } from "../src/backend/mock/demo.ts";
import type { LocalDraft } from "../src/compose/model.ts";
import { resetSendFlow } from "../src/compose/sendFlow.ts";
import { memoryStore } from "../src/lib/kv.ts";
import { BodyCache } from "../src/mail/bodyCache.ts";
import { App } from "../src/ui-focus/app/App.tsx";
import { resetDesk } from "../src/ui-focus/data/mailbox.tsx";
import { resetStores } from "../src/ui-focus/data/stores.ts";
import { view } from "../src/ui-focus/home/view.ts";
import { itsWords } from "../src/ui-focus/search/terms.ts";
import { ruleWords } from "../src/ui-focus/settings/ruleWords.ts";
import { partOf } from "../src/ui-focus/settings/SettingsPage.tsx";
import { browserOf } from "../src/ui-focus/settings/You.tsx";

type Demo = Awaited<ReturnType<typeof startDemo>>;
async function open(path: string, demo = "ready", before?: (backend: Demo) => Promise<void>) {
  window.history.replaceState(null, "", `${path}${path.includes("?") ? "&" : "?"}demo=${demo}&instant=1`);
  const backend = await startDemo("focus");
  await before?.(backend);
  render(
    <App
      backend={backend}
      syncOrigin="http://localhost:3000"
      bodyCache={new BodyCache({ store: memoryStore() })}
    />,
    { reactStrictMode: true },
  );
  return backend;
}
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }),
    );
  });
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) => fireEvent.click(await button(name));
const dialog = () => screen.findByRole("dialog");

beforeEach(() => {
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  sessionStorage.clear();
  localStorage.clear();
  resetSendFlow();
  resetStores();
  resetDesk(memoryStore<LocalDraft>());
  view.set({ rest: false, reading: null });
});

describe("getting in", () => {
  it("says that a code is wrong, and lets another one in", async () => {
    const user = userEvent.setup();
    await open("/", "signedout");
    await user.type(await screen.findByLabelText(/email/i), "sami@northlight.example.com{Enter}");
    const code = await screen.findByLabelText("Six digits from the email");
    await user.type(code, "111111");
    expect((await screen.findByRole("alert")).textContent).toMatch(/code/i);
    await user.clear(code);
    await user.type(code, "123456");
    await waitFor(() => expect(document.querySelector(".fo-app")).toBeTruthy(), { timeout: 5000 });
  });

  it("reads nothing for whoever says no", async () => {
    // Google sends the browser away and back; the test starts where it comes back.
    const backend = await open("/", "onboarding", async ({ worker }) => {
      const back = await worker.connectStart("google", { returnTo: `${window.location.origin}/onboarding` });
      window.history.replaceState(null, "", new URL(back).pathname + new URL(back).search);
    });
    const save = vi.spyOn(backend.useMutations(), "saveAiSettings");
    const run = vi.spyOn(backend.api, "streamFeature");
    await press("No, I write myself");
    expect(await screen.findByRole("heading", { name: "Your mail is on its way." })).toBeTruthy();
    await press("Open your mail");
    await waitFor(() => expect(document.querySelector(".fo-app")).toBeTruthy());
    expect(save).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("the lists", () => {
  const lines = () =>
    [...document.querySelectorAll<HTMLElement>(".fo-list [data-id]")].map((l) => l.dataset.id!);

  it("archives several and brings all of them back with one Undo", async () => {
    await open("/inbox");
    await waitFor(() => expect(lines().length).toBeGreaterThan(5));
    const [a, b, c] = lines() as [string, string, string];
    key("j");
    key("x");
    key("J", { shiftKey: true });
    key("J", { shiftKey: true });
    expect(await screen.findByText("Three conversations")).toBeTruthy();
    key("e");
    await waitFor(() => expect(lines()).not.toContain(a));
    expect(lines()).not.toContain(b);
    expect(lines()).not.toContain(c);
    key("z");
    await waitFor(() => expect(lines().slice(0, 3)).toEqual([a, b, c]));
  });

  it("lists a message that was started and closed, before the provider's row is there", async () => {
    const backend = await open("/compose");
    const put = vi.spyOn(backend.worker, "putDraft");
    await press("Write it myself");
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Subject" }), "A started letter");
    await waitFor(() => expect(put).toHaveBeenCalled(), { timeout: 4000 });
    await waitFor(() => expect(screen.getByText("Draft saved.")).toBeTruthy());
    await press("Close");
    act(() => navigate("/drafts"));
    fireEvent.click(await screen.findByText("A started letter"));
    expect(await screen.findByRole("textbox", { name: "Subject" })).toHaveProperty(
      "value",
      "A started letter",
    );
  });

  it("takes a scheduled message back to be changed, and it is not sent", async () => {
    const backend = await open("/search?q=in:scheduled");
    expect(await screen.findByText("Happy birthday")).toBeTruthy();
    const cancel = vi.spyOn(backend.useMutations(), "cancelSend");
    fireEvent.click((await screen.findAllByRole("button", { name: /^Open and change/ }))[0]!);
    await waitFor(() => expect(document.querySelector(".fo-editor")?.textContent).toBeTruthy());
    expect(window.location.pathname).toBe("/compose");
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe("search", () => {
  it("shows what it understood, lets a part be taken out, and says when nothing is left", async () => {
    const user = userEvent.setup();
    await open("/search?q=from:ines%20is:starred%20lisbon");
    expect(await screen.findByText("Nothing matches all of this.")).toBeTruthy();
    expect(await button("From Ines")).toBeTruthy();
    await user.click(await button("Without “Starred”"));
    await waitFor(() => expect(decodeURIComponent(window.location.search)).not.toContain("starred"));
    expect(screen.queryByRole("button", { name: "Starred" })).toBeNull();
  });
});

describe("a sentence nobody reads", () => {
  it("is looked for by the words that say something", () => {
    expect(itsWords("the contract from Halden")).toBe("contract Halden");
    expect(itsWords('what did Ines say about "final version"?')).toBe('Ines say "final version"');
    expect(itsWords("what is it")).toBe("what is it");
  });
});

describe("settings", () => {
  it("finds the part every known address means", () => {
    expect(partOf("ai")).toBe("akatsuki");
    expect(partOf("billing")).toBe("plan");
    expect(partOf("identities")).toBe("accounts");
    expect(partOf("rules")).toBe("rules");
    expect(partOf("nowhere")).toBeNull();
  });

  it("saves an answer, and goes back to the old one when that fails", async () => {
    const backend = await open("/settings");
    const save = vi.spyOn(backend.useMutations(), "updatePrefs");
    await press("Taking back: 10 seconds");
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "30 seconds" }));
    expect(save).toHaveBeenCalledWith({ patch: { undoSendSeconds: 30 } });
    expect(await button("Taking back: 30 seconds")).toBeTruthy();
    save.mockRejectedValueOnce(new Error("offline"));
    await press("Taking back: 30 seconds");
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "5 seconds" }));
    expect(await screen.findByText(/That was not saved/)).toBeTruthy();
    expect(await button("Taking back: 30 seconds")).toBeTruthy();
  });

  it("turns Akatsuki off by withdrawing the consent, and then shows what saying yes means", async () => {
    const backend = await open("/settings/ai");
    const save = vi.spyOn(backend.useMutations(), "saveAiSettings");
    await press("First drafts: Ahead of time");
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Never, turn Akatsuki off" }));
    expect(await screen.findByRole("heading", { name: "Akatsuki is off" })).toBeTruthy();
    expect(save.mock.lastCall![0].consent?.grantedAt).toBeUndefined();
    expect(save.mock.lastCall![0].consent?.autoTriage).toBe(false);
    await press("Let Akatsuki write first drafts");
    expect(await button("First drafts: Ahead of time")).toBeTruthy();
    expect(save.mock.lastCall![0].consent?.grantedAt).toBeGreaterThan(0);
  });

  it("forgets one thing it knew and remembers it again with Undo", async () => {
    await open("/settings/memory");
    const known = "The studio is closed from 24 December to 3 January.";
    await waitFor(() => expect(screen.getByText(known)).toBeTruthy(), { timeout: 9000 });
    fireEvent.click(screen.getByRole("button", { name: `Forget ${known}` }));
    await waitFor(() => expect(screen.queryByText(known)).toBeNull());
    await screen.findByText("Forgot this");
    key("z");
    expect(await screen.findByText(known)).toBeTruthy();
  });

  it("deletes the account only for the exact word, and only when the plan could be ended", async () => {
    const user = userEvent.setup();
    const backend = await open("/settings/data");
    const remove = vi.spyOn(backend.useMutations(), "deleteAccount").mockResolvedValue(undefined);
    const cancel = vi.spyOn(backend.api, "cancel").mockRejectedValue(new Error("no answer"));
    const out = vi.spyOn(backend.auth, "signOut").mockResolvedValue(undefined);
    await press("Delete");
    const box = within(await dialog());
    await user.type(box.getByLabelText("Type DELETE"), "delete{Enter}");
    expect((await box.findByRole("alert")).textContent).toBe("Type DELETE in capitals.");
    expect(cancel).not.toHaveBeenCalled();
    await user.clear(box.getByLabelText("Type DELETE"));
    await user.type(box.getByLabelText("Type DELETE"), "DELETE{Enter}");
    await waitFor(() => expect(box.getByRole("alert").textContent).toMatch(/nothing was deleted/));
    expect(remove).not.toHaveBeenCalled();
    cancel.mockResolvedValue(undefined as never);
    await user.type(box.getByLabelText("Type DELETE"), "{Enter}");
    await waitFor(() => expect(remove).toHaveBeenCalledWith({ confirm: "DELETE" }));
    await waitFor(() => expect(out).toHaveBeenCalledOnce());
  });

  it("keeps a signature it did not touch, and refuses a broken address for answers", async () => {
    const user = userEvent.setup();
    const backend = await open("/settings/accounts");
    const save = vi.spyOn(backend.useMutations(), "updateIdentity");
    const things = await waitFor(() => {
      const all = document.querySelectorAll<HTMLElement>("#set-accounts .fo-things");
      expect(all.length).toBe(2);
      return all;
    });
    fireEvent.click(within(things[1]!).getAllByRole("button")[0]!);
    const box = within(await dialog());
    await user.type(box.getByLabelText("Answers go to"), "nobody{Enter}");
    expect((await box.findByRole("alert")).textContent).toMatch(/not an email address/);
    await user.clear(box.getByLabelText("Answers go to"));
    await user.clear(box.getByLabelText("Name"));
    await user.type(box.getByLabelText("Name"), "Sami B.{Enter}");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]![0]).toMatchObject({ name: "Sami B." });
    expect(save.mock.calls[0]![0]).not.toHaveProperty("signatureHtml");
  });

  it("reads a rule as a sentence", () => {
    const ctx = { labels: [], accounts: [] };
    const rule = {
      match: "all" as const,
      conds: [
        { f: "from_domain" as const, eq: "alpinerail.example.com" },
        { f: "subject_contains" as const, text: "receipt" },
        { f: "is_bulk" as const, eq: false },
      ],
    };
    expect(ruleWords(rule, [{ type: "archive" }, { type: "read" }], ctx)).toBe(
      "When the sender is at alpinerail.example.com, the subject says “receipt” and it is not a mass mailing, archive it and mark it as read.",
    );
  });

  it("names a browser", () => {
    expect(browserOf("Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0")).toBe(
      "Firefox on Linux",
    );
    expect(
      browserOf(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605 Version/19 Safari/604",
      ),
    ).toBe("Safari on iPhone");
  });
});
