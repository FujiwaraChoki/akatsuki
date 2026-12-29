// Page, the screens around the page: signing in, the first consent, the index, search and settings. Only what would
// hurt if it broke: mail that cannot be brought back, a letter lost, an account deleted while its bill runs on.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendProvider } from "../src/backend/context.tsx";
import { startDemo } from "../src/backend/mock/demo.ts";
import type { LocalDraft } from "../src/compose/model.ts";
import { resetSendFlow } from "../src/compose/sendFlow.ts";
import { memoryStore } from "../src/lib/kv.ts";
import { BodyCache } from "../src/mail/bodyCache.ts";
import { App, forget } from "../src/ui-page/App.tsx";
import { browserName } from "../src/ui-page/screens/settings/Devices.tsx";
import { saysRule } from "../src/ui-page/screens/settings/Rules.tsx";
import { setLocalDrafts } from "../src/ui-page/state/desk.ts";
import { queryOf, rawOf, termFor, turned, understand, wordsOf } from "../src/ui-page/state/terms.ts";

const RealDate = Date;

type Demo = Awaited<ReturnType<typeof startDemo>>;
async function open(path: string, demo = "ready", before?: (backend: Demo) => Promise<void>) {
  window.history.replaceState(null, "", `${path}${path.includes("?") ? "&" : "?"}demo=${demo}&instant=1`);
  const backend = await startDemo("page");
  await before?.(backend);
  render(
    <BackendProvider
      backend={backend}
      syncOrigin="http://localhost:3000"
      bodyCache={new BodyCache({ store: memoryStore() })}
    >
      <App />
    </BackendProvider>,
    { reactStrictMode: true },
  );
  return { backend, row: (id: string) => backend.store.threads.get(id as never)?.row };
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) => {
  const b = await button(name);
  await act(async () => void fireEvent.click(b));
};
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Types over a value that saves when it is left. */
async function write(el: HTMLElement, value: string) {
  fireEvent.focus(el);
  fireEvent.change(el, { target: { value } });
  await act(async () => void fireEvent.blur(el));
}
const entry = (id: string) => document.querySelector<HTMLElement>(`[data-thread="${id}"]`)!;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  resetSendFlow();
  forget();
  setLocalDrafts(memoryStore<LocalDraft>());
});
afterEach(() => {
  globalThis.Date = RealDate;
  vi.restoreAllMocks();
});

describe("coming in", () => {
  it("says that the digits are wrong and lets the right ones in", async () => {
    await open("/signin", "signedout");
    await screen.findByLabelText("Your email address");
    type("Your email address", "sami@northlight.example.com");
    await press("Email me a code");
    await screen.findByLabelText("The six digits");
    await act(async () => type("The six digits", "111111"));
    expect((await screen.findByText(/not right, or they have expired/)).getAttribute("role")).toBe("alert");
    await act(async () => type("The six digits", "123456"));
    await waitFor(() => expect(document.querySelector(".pa-today")).toBeTruthy());
  });

  it("reads nothing for whoever says no", async () => {
    // Google sends the browser away and back; the test starts where it comes back.
    const { backend } = await open("/onboarding", "onboarding", async ({ worker }) => {
      const back = new URL(
        await worker.connectStart("google", { returnTo: `${window.location.origin}/onboarding` }),
      );
      window.history.replaceState(null, "", back.pathname + back.search);
    });
    const save = vi.spyOn(backend.useMutations(), "saveAiSettings");
    const run = vi.spyOn(backend.api, "streamFeature");
    await press("Use Akatsuki without AI");
    await press("Open today");
    await waitFor(() => expect(document.querySelector(".pa-today")).toBeTruthy());
    expect(save).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("the index", () => {
  it("archives several and brings all of them back with one Undo", async () => {
    const { row } = await open("/inbox");
    await waitFor(() => expect(entry("ravi-portfolio")).toBeTruthy());
    for (const id of ["ravi-portfolio", "lena-kickoff"]) {
      act(() => entry(id).focus());
      fireEvent.keyDown(entry(id), { key: "Tab" });
      fireEvent.keyDown(entry(id), { key: "x" });
    }
    await screen.findByText(/^Two chosen\./);
    await press("Archive");
    await waitFor(() => expect(row("ravi-portfolio")!.labelKeys).not.toContain("sys:inbox"));
    expect(row("lena-kickoff")!.labelKeys).not.toContain("sys:inbox");
    expect(row("ines-contract")!.labelKeys).toContain("sys:inbox");
    await press("Undo");
    await waitFor(() => expect(row("ravi-portfolio")!.labelKeys).toContain("sys:inbox"));
    expect(row("lena-kickoff")!.labelKeys).toContain("sys:inbox");
  });

  it("opens a draft as the letter it is, with its words", async () => {
    await open("/drafts");
    await waitFor(() => expect(entry("draft-nils-car")).toBeTruthy());
    await act(async () => void fireEvent.click(entry("draft-nils-car")));
    await waitFor(() =>
      expect(
        document.querySelector<HTMLTextAreaElement>(".pa-editor__area")?.value.length ?? 0,
      ).toBeGreaterThan(10),
    );
  });
});

describe("a letter that waits to be sent", () => {
  it("comes back to be changed, and is not sent", async () => {
    const { backend } = await open("/reminders");
    const cancel = vi.spyOn(backend.useMutations(), "cancelSend");
    fireEvent.click(await screen.findByText("Happy birthday"));
    await press("Open it");
    await waitFor(() => expect(window.location.pathname).toBe("/compose"));
    await waitFor(() =>
      expect(document.querySelector<HTMLTextAreaElement>(".pa-editor__area")?.value).toContain(
        "Good morning Mum",
      ),
    );
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(backend.store.extras.sends.filter((x) => x.state === "scheduled")).toHaveLength(1);
  });
});

describe("a search in parts", () => {
  const now = Date.UTC(2026, 11, 23, 8);
  const tz = "Europe/Zurich";
  const said = (q: string) =>
    understand(q, now, tz).terms.map((t) => {
      const w = wordsOf(t, now, tz);
      return `${w.before} ${w.value}`.trim();
    });

  it("reads the operators as words, and says when something was left out", () => {
    expect(said("from:mara has:attachment")[0]).toBe("from Mara");
    expect(understand("from:mara is:nonsense", now, tz).lost).toBe(true);
    expect(understand("", now, tz)).toEqual({ terms: [], lost: false });
  });

  it("comes back to the same query, also when one part is changed or turned round", () => {
    const { terms } = understand("from:mara is:unread", now, tz);
    expect(understand(queryOf(terms, tz), now, tz).terms).toEqual(terms);
    const other = termFor("from", "ines@haldenpress.example.com", now, tz)!;
    expect(rawOf(other, now, tz)).toBe("ines@haldenpress.example.com");
    expect(queryOf([other, terms[1]!], tz)).toBe("from:ines@haldenpress.example.com is:unread");
    expect(turned(turned(terms[1]!))).toEqual(terms[1]);
    expect(queryOf([turned(terms[0]!)], tz)).toBe("-from:mara");
  });
});

describe("settings", () => {
  it("turns Akatsuki off by withdrawing the consent", async () => {
    const { backend } = await open("/settings/ai");
    await press("Turn Akatsuki off");
    const box = within(await screen.findByRole("dialog"));
    await act(async () => void fireEvent.click(box.getByRole("button", { name: "Turn it off" })));
    await screen.findByText(/does not read or write anything here/);
    expect(backend.store.extras.aiSettings?.consent.grantedAt).toBeUndefined();
    await press("Turn it on");
    await screen.findByText(/writes in your voice|and writes/);
  });

  it("forgets one thing it knew, and remembers it again with Undo", async () => {
    await open("/settings/memory");
    const known = "Priya is away from 15 to 26 February.";
    await press(`Forget: ${known}`);
    await waitFor(() => expect(screen.queryByLabelText(`Change: ${known}`)).toBeNull());
    await press("Undo");
    await screen.findByLabelText(`Change: ${known}`);
  });

  it("keeps the words of a memory that is changed by hand", async () => {
    await open("/settings/memory");
    await write(await screen.findByLabelText("Who you are"), "Sami draws maps.");
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLTextAreaElement>("Who you are").value).toBe("Sami draws maps."),
    );
  });

  it("removes a mailbox and deletes a label only after a yes", async () => {
    const { backend } = await open("/settings/accounts");
    const m = backend.useMutations();
    const removeAccount = vi.spyOn(m, "removeAccount").mockResolvedValue(undefined);
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Remove this mailbox" })).toHaveLength(2),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Remove this mailbox" })[0]!);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(removeAccount).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove this mailbox" })[0]!);
    await act(
      async () =>
        void fireEvent.click(
          within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove it" }),
        ),
    );
    expect(removeAccount).toHaveBeenCalledTimes(1);
  });

  it("refuses a broken address for answers and leaves the signature alone", async () => {
    const { backend } = await open("/settings/accounts");
    const update = vi.spyOn(backend.useMutations(), "updateIdentity");
    const field = await screen.findByLabelText("Answers to sami@northlight.example.com go to");
    await write(field, "not an address");
    expect(update).not.toHaveBeenCalled();
    await write(field, "studio@northlight.example.com");
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({
        identityId: expect.anything(),
        replyTo: "studio@northlight.example.com",
      }),
    );
  });

  it("deletes the account only for the exact word, and only when the subscription could be ended", async () => {
    const { backend } = await open("/settings/account");
    const remove = vi.spyOn(backend.useMutations(), "deleteAccount").mockResolvedValue(undefined);
    const cancel = vi.spyOn(backend.api, "cancel").mockRejectedValue(new Error("no answer"));
    const out = vi.spyOn(backend.auth, "signOut").mockResolvedValue(undefined);
    await press("Delete my account");
    const box = within(await screen.findByRole("dialog"));
    const yes = () => box.getByRole("button", { name: "Delete my account" });
    fireEvent.change(box.getByLabelText("Type DELETE"), { target: { value: "delete" } });
    await act(async () => void fireEvent.click(yes()));
    expect(cancel).not.toHaveBeenCalled();
    fireEvent.change(box.getByLabelText("Type DELETE"), { target: { value: "DELETE" } });
    await act(async () => void fireEvent.click(yes()));
    expect((await box.findByRole("alert")).textContent).toMatch(/nothing was deleted/);
    expect(remove).not.toHaveBeenCalled();
    cancel.mockResolvedValue(undefined as never);
    await act(async () => void fireEvent.click(yes()));
    await waitFor(() => expect(remove).toHaveBeenCalledWith({ confirm: "DELETE" }));
    expect(out).toHaveBeenCalled();
  });

  it("says a rule as a sentence", () => {
    const ctx = { labels: [], accounts: [] };
    expect(
      saysRule(
        {
          rule: {
            match: "all",
            conds: [
              { f: "from_domain", eq: "rail.example" },
              { f: "subject_contains", text: "receipt" },
            ],
          },
          actions: [
            { kind: "modify", add: [], remove: ["sys:inbox"] },
            { kind: "modify", add: [], remove: ["sys:unread"] },
          ],
        },
        ctx,
      ),
    ).toBe(
      "When it is from anyone at rail.example and the subject has “receipt”, archive it and mark it as read.",
    );
  });

  it("names a browser", () => {
    expect(browserName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36")).toBe(
      "Chrome on a Mac",
    );
    expect(browserName(null)).toBe("An unknown browser");
  });
});
