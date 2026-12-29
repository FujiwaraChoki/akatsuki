// Focus, the promises that would hurt if they broke: a blank holds Send, typed text is never lost, everything that
// leaves can come back, and writing it yourself is one press away and back.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startDemo } from "../src/backend/mock/demo.ts";
import type { LocalDraft } from "../src/compose/model.ts";
import { resetSendFlow } from "../src/compose/sendFlow.ts";
import { memoryStore } from "../src/lib/kv.ts";
import { BodyCache } from "../src/mail/bodyCache.ts";
import { App } from "../src/ui-focus/app/App.tsx";
import { desk, draftStore, resetDesk } from "../src/ui-focus/data/mailbox.tsx";
import { replies, resetStores } from "../src/ui-focus/data/stores.ts";
import { view } from "../src/ui-focus/home/view.ts";

const RealDate = Date;

async function open(demo = "ready", path = "/") {
  window.history.replaceState(null, "", `${path}${path.includes("?") ? "&" : "?"}demo=${demo}&instant=1`);
  const backend = await startDemo("focus");
  // The server holds a message for the undo window; what must never happen is a send that Undo did not cancel.
  const send = vi.spyOn(backend.worker, "send");
  render(
    <App
      backend={backend}
      syncOrigin="http://localhost:3000"
      bodyCache={new BodyCache({ store: memoryStore() })}
    />,
    { reactStrictMode: true },
  );
  return { backend, send };
}
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }),
    );
  });
const sendKey = () => key("Enter", { ctrlKey: true });
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const sheet = () => document.querySelector<HTMLElement>("#root .fo-editor, .fo-app .fo-editor")!;
const words = () => sheet()?.textContent ?? "";
/** What the person on screen is called. */
const who = () => document.querySelector(".fo-stage .fo-who__name")?.textContent;
const ready = async (name: string) => {
  await waitFor(() => expect(who()).toBe(name));
  await waitFor(() => expect(replies.get(currentId()).status).toBe("ready"));
};
const currentId = () => {
  const el = document.querySelector<HTMLElement>('.fo-margin [aria-current="true"]');
  return el?.closest("li")?.dataset.id ?? "";
};
/** Types as the browser does: the document changes, and the editor reads it. */
async function type(text: string) {
  await act(async () => {
    sheet().querySelector("p")!.textContent = text;
    await Promise.resolve();
  });
  await waitFor(() => expect(words()).toContain(text));
}
const goTo = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name }));
  await ready(name);
};

beforeEach(() => {
  window.scrollTo = () => {};
  sessionStorage.clear();
  localStorage.clear();
  resetSendFlow();
  resetStores();
  resetDesk(memoryStore<LocalDraft>());
  view.set({ rest: false, reading: null });
});
afterEach(() => {
  globalThis.Date = RealDate;
});

describe("the run", () => {
  it("opens the first person with an answer already written, and Send moves on at once", async () => {
    const { send } = await open();
    await ready("Ravi Menon");
    expect(words()).toContain("Yes, I would like to lead it.");
    sendKey();
    await waitFor(() => expect(who()).toBe("Ines Duarte"));
    // The next answer was there before she was.
    expect(words()).toContain("7.2");
    expect(await screen.findByText("Sending to Ravi")).toBeTruthy();
    // The server holds it for the undo window.
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0]![0].undoSeconds).toBeGreaterThan(0);
  });

  it("brings a sent reply back with every word", async () => {
    const { backend } = await open();
    await ready("Ravi Menon");
    await type("Hi Ravi, with my own words");
    sendKey();
    await waitFor(() => expect(who()).toBe("Ines Duarte"));
    await screen.findByText("Sending to Ravi");
    key("z");
    await waitFor(() => expect(who()).toBe("Ravi Menon"));
    await waitFor(() => expect(words()).toContain("Hi Ravi, with my own words"));
    await screen.findByText("Not sent");
    expect([...backend.store.sentBodies.values()].some((b) => b.text.includes("my own words"))).toBe(false);
  });

  it("gives the words back at once while a save is still on its way, and saves what follows", async () => {
    const { backend, send } = await open();
    await ready("Ravi Menon");
    let finish = () => {};
    const slow = new Promise<void>((r) => (finish = r));
    const put = backend.worker.putDraft.bind(backend.worker);
    const saves = vi.spyOn(backend.worker, "putDraft").mockImplementation(async (id, body) => {
      await slow;
      return put(id, body);
    });
    await type("Hi Ravi, slow line");
    await waitFor(() => expect(saves).toHaveBeenCalled(), { timeout: 4000 });
    sendKey();
    await waitFor(() => expect(who()).toBe("Ines Duarte"));
    key("z");
    await waitFor(() => expect(words()).toContain("Hi Ravi, slow line"));
    expect(screen.getByText("Not sent")).toBeTruthy();
    await type("Hi Ravi, slow line, and more");
    await act(async () => finish());
    await waitFor(() => expect(JSON.stringify(saves.mock.lastCall)).toContain("and more"), { timeout: 5000 });
    // Saved on top of the slow save, not beside it.
    expect(saves.mock.lastCall![1].baseVersion).toBeGreaterThan(0);
    expect(send).not.toHaveBeenCalled();
    expect(words()).toContain("and more");
  });

  it("gives the words back at once while the server is still asked to stop the message", async () => {
    const { backend } = await open();
    await ready("Ravi Menon");
    await type("Hi Ravi, wait a moment");
    let answer = (_: { result: "cancelled" | "too_late" }) => {};
    const cancel = vi
      .spyOn(backend.useMutations(), "cancelSend")
      .mockImplementation(() => new Promise((r) => (answer = r)) as never);
    sendKey();
    await waitFor(() => expect(who()).toBe("Ines Duarte"));
    await waitFor(() => expect(backend.worker.send).toHaveBeenCalled());
    key("z");
    await waitFor(() => expect(words()).toContain("Hi Ravi, wait a moment"));
    expect(screen.getByText("Taking it back")).toBeTruthy();
    // It was too late: the page does not pretend that it still waits for a Send.
    await act(async () => answer({ result: "too_late" }));
    await screen.findByText(/Too late to undo/);
    await waitFor(() => expect(who()).toBe("Ines Duarte"));
    cancel.mockRestore();
  });

  it("archives without an answer, and Undo puts the person back in their place", async () => {
    const { backend } = await open();
    await ready("Ravi Menon");
    const id = currentId();
    key("e");
    await waitFor(() => expect(who()).toBe("Ines Duarte"));
    const row = () => backend.store.threads.get(id)!.row;
    expect(row().labelKeys).not.toContain("sys:inbox");
    key("z");
    await waitFor(() => expect(who()).toBe("Ravi Menon"));
    expect(row().labelKeys).toContain("sys:inbox");
  });

  it("ends, and only says what was done", async () => {
    await open("done");
    await waitFor(() => expect(heading()).toBe("That’s everyone."));
    expect(screen.getByText("Nobody needs an answer from you.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Archive all/ }));
    await waitFor(() => expect(screen.getByText(/^You archived/)).toBeTruthy());
    key("z");
    await waitFor(() => expect(screen.getByRole("button", { name: /^Archive all/ })).toBeTruthy());
  });
});

describe("the reply", () => {
  it("is held by a blank, says which one, and goes when it is filled", async () => {
    const { send } = await open();
    await ready("Ravi Menon");
    await goTo("Lena Fischer");
    expect(screen.getByRole("button", { name: "Fill in the time" })).toBeTruthy();
    sendKey();
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Fill in the time before you send.",
    );
    expect(who()).toBe("Lena Fischer");
    expect(send).not.toHaveBeenCalled();
    act(() => replies.edit(currentId(), replies.get(currentId()).text.replace("[time]", "10:00")));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy());
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    sendKey();
    await waitFor(() => expect(who()).toBe("Tomas Novak"));
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0]?.[0].draft?.text).toContain("10:00");
  });

  it("keeps what was typed when the person moves on and comes back", async () => {
    await open();
    await ready("Ravi Menon");
    await type("Half a sentence");
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    key("ArrowRight");
    await waitFor(() => expect(who()).toBe("Ines Duarte"));
    key("ArrowLeft");
    await waitFor(() => expect(who()).toBe("Ravi Menon"));
    expect(words()).toContain("Half a sentence");
  });

  it("saves what was typed on this device right away", async () => {
    await open();
    await ready("Ravi Menon");
    const id = currentId();
    await type("Kept on this device");
    act(() => desk.flush());
    expect(desk.get(id)?.draft.body).toContain("Kept on this device");
    // As after a reload: the device has it, and nothing else is asked.
    await waitFor(async () =>
      expect((await draftStore().entries()).map(([, d]) => d.body).join()).toContain("Kept on this device"),
    );
  });

  it("can be written by hand, and the prepared answer comes back with one press", async () => {
    await open();
    await ready("Ravi Menon");
    const before = words();
    fireEvent.click(screen.getByRole("button", { name: "Write it myself" }));
    await waitFor(() => expect(words()).toBe(""));
    await type("In my own hand");
    expect(screen.getByText("Written by you.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Let Akatsuki write it" }));
    await waitFor(() => expect(words()).toBe(before));
    fireEvent.click(screen.getByRole("button", { name: "Write it myself" }));
    await waitFor(() => expect(words()).toContain("In my own hand"));
  });

  it("has the cursor in the text the moment it is written by hand, so the first letters are not shortcuts", async () => {
    await open();
    await ready("Ravi Menon");
    fireEvent.click(screen.getByRole("button", { name: "Write it myself" }));
    // No waiting on purpose: whoever types at once must land in the text.
    expect(sheet().contains(document.activeElement)).toBe(true);
    key("h");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(who()).toBe("Ravi Menon");
  });

  it("asks for a time afresh whenever Later is opened again", async () => {
    await open();
    await ready("Ravi Menon");
    const user = userEvent.setup();
    key("h");
    await user.type(await screen.findByPlaceholderText("Friday at 10, in two weeks"), "friday");
    await user.keyboard("{Escape}");
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    await waitFor(() =>
      expect(screen.getByPlaceholderText("Friday at 10, in two weeks")).toHaveProperty("value", ""),
    );
  });

  it("changes stance with a number, and Previous version goes back", async () => {
    await open();
    await ready("Ravi Menon");
    const first = words();
    key("2");
    await waitFor(() => expect(words()).not.toBe(first));
    fireEvent.click(screen.getByRole("button", { name: "Previous version" }));
    await waitFor(() => expect(words()).toBe(first));
  });

  it("rewrites on an instruction", async () => {
    await open();
    await ready("Ravi Menon");
    const first = words();
    const say = screen.getByRole("textbox", { name: "Say what to change" });
    await userEvent.setup().type(say, "shorter{Enter}");
    await waitFor(() => expect(replies.get(currentId()).status).toBe("ready"));
    await waitFor(() => expect(words().length).toBeLessThan(first.length));
  });
});

describe("without Akatsuki", () => {
  it("is a mail client with the same page when it is off", async () => {
    await open("ai-off");
    await waitFor(() => expect(who()).toBeTruthy());
    await screen.findByText("Written replies are turned off.");
    expect(screen.queryByRole("textbox", { name: "Say what to change" })).toBeNull();
    await type("By hand");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send" }).getAttribute("aria-disabled")).toBeNull(),
    );
  });

  it("says what happened when the answer could not be written", async () => {
    await open("ai-error");
    await screen.findByText("Akatsuki could not write this reply.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Write it myself" }));
    await type("Still here");
  });
});

describe("a new message", () => {
  it("takes along what was typed when it is written by hand after all, and the cursor is in To", async () => {
    await open("ready", "/compose");
    const box = await screen.findByRole("textbox", { name: "What do you want to say, and to whom?" });
    await userEvent.setup().type(box, "Dinner moves to eight");
    fireEvent.click(screen.getByRole("button", { name: "Write it myself" }));
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "To" }));
    await waitFor(() => expect(words()).toContain("Dinner moves to eight"));
  });

  it("starts from one question and fills every field", async () => {
    await open("ready", "/compose");
    const box = await screen.findByRole("textbox", { name: "What do you want to say, and to whom?" });
    await userEvent.setup().type(box, "Tell Tomas that dinner moves to eight{Enter}");
    await waitFor(() => expect(words()).toMatch(/eight/));
    expect(screen.getByRole("textbox", { name: "Subject" })).toHaveProperty("value", "Dinner moves to eight");
    expect(screen.getByText("Tomas Novak")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send" }).getAttribute("aria-disabled")).toBeNull(),
    );
    sendKey();
    await screen.findByText("Sending to Tomas");
    expect(window.location.pathname).toBe("/");
    key("z");
    await waitFor(() => expect(words()).toMatch(/eight/));
    expect(window.location.pathname).toBe("/compose");
  });
});
