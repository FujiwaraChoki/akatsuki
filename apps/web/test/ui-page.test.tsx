// Page, the promises that would hurt if they broke: a blank holds Send, typed text is never lost, what was done can
// be undone and is told where it stood, nothing changes mail before a plan was agreed to.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendProvider } from "../src/backend/context.tsx";
import { startDemo } from "../src/backend/mock/demo.ts";
import type { LocalDraft } from "../src/compose/model.ts";
import { resetSendFlow } from "../src/compose/sendFlow.ts";
import { type KvStore, memoryStore } from "../src/lib/kv.ts";
import { BodyCache } from "../src/mail/bodyCache.ts";
import { App, forget } from "../src/ui-page/App.tsx";
import { typeset } from "../src/ui-page/kit/text.ts";
import { ConsentWords } from "../src/ui-page/screens/Offer.tsx";
import { type DayEvent, latestOf, weave } from "../src/ui-page/state/day.ts";
import { replies, setLocalDrafts } from "../src/ui-page/state/desk.ts";

const RealDate = Date;
let drafts: KvStore<LocalDraft>;

async function open(path = "/home", demo = "ready") {
  window.history.replaceState(null, "", `${path}${path.includes("?") ? "&" : "?"}demo=${demo}&instant=1`);
  const backend = await startDemo("page");
  const send = vi.spyOn(backend.worker, "send");
  const view = render(
    <BackendProvider
      backend={backend}
      syncOrigin="http://localhost:3000"
      bodyCache={new BodyCache({ store: memoryStore() })}
    >
      <App />
    </BackendProvider>,
    { reactStrictMode: true },
  );
  const row = (id: string) => backend.store.threads.get(id as never)?.row;
  return { backend, send, row, ...view };
}

const page = () => document.querySelector(".pa-today")?.textContent ?? "";
const sentence = (id: string) => document.querySelector<HTMLElement>(`.pa-today [data-thread="${id}"]`)!;
const area = () => document.querySelector<HTMLTextAreaElement>(".pa-editor__area")!;
const sendButton = () => document.querySelector<HTMLButtonElement>(".pa-button--send")!;
const line = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Tell Akatsuki what to do" });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
async function openReply(id: string) {
  await waitFor(() => expect(sentence(id)).toBeTruthy());
  fireEvent.click(sentence(id));
  await waitFor(() => expect(replies.get(id).status).toBe("ready"));
  await waitFor(() => expect(area().value).not.toBe(""));
}
async function say(text: string) {
  await waitFor(() => expect(page()).toContain("Ravi"));
  fireEvent.change(line(), { target: { value: text } });
  await act(async () => {
    fireEvent.submit(line().closest("form")!);
  });
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  resetSendFlow();
  forget();
  drafts = memoryStore<LocalDraft>();
  setLocalDrafts(drafts);
});
afterEach(() => {
  globalThis.Date = RealDate;
});

describe("the page", () => {
  it("says who needs the person, what is worth knowing and what was set aside", async () => {
    await open();
    await waitFor(() => expect(page()).toMatch(/^Five people need you\. Ravi/));
    await waitFor(() => expect(page()).toContain("Worth knowing."));
    expect(page()).toContain("Set aside. Six newsletters, two receipts and three notifications.");
    expect(await screen.findByRole("heading", { name: "Yesterday" })).toBeTruthy();
  });

  it("rewrites a sentence where it stood, and Undo writes it back", async () => {
    const { row } = await open();
    await openReply("ines-contract");
    press("Archive");
    await waitFor(() =>
      expect(page()).toMatch(/^Four people need you\. Ravi.*You archived the conversation with Ines\..*Lena/),
    );
    expect(row("ines-contract")!.labelKeys).not.toContain("sys:inbox");
    press("Undo");
    await waitFor(() => expect(page()).toMatch(/^Five people need you\./));
    expect(row("ines-contract")!.labelKeys).toContain("sys:inbox");
  });

  it("is a plain list of facts with a way to turn Akatsuki on when it is off", async () => {
    await open("/home", "ai-off");
    // Nobody has judged who needs an answer, so the page does not claim to know.
    await waitFor(() => expect(page()).toMatch(/^\w+ people wrote to you\./));
    expect(page()).not.toContain("need you");
    expect(screen.getByRole("button", { name: "Turn it on" })).toBeTruthy();
    // Nothing is ranked either: the mail stands in the order it came.
    await waitFor(() => expect(page()).toMatch(/Ravi wrote.*Ines wrote.*Mara asks.*Kwame wrote/));
    await waitFor(() => expect(sentence("ravi-portfolio")).toBeTruthy());
    fireEvent.click(sentence("ravi-portfolio"));
    await waitFor(() => expect(area()).toBeTruthy());
    expect(area().value).toBe("");
    expect(screen.queryByRole("button", { name: "Say it differently" })).toBeNull();
  });
});

describe("the reply", () => {
  it("is held by a blank and says what is missing; filled in, it goes", async () => {
    const { send } = await open();
    await openReply("lena-kickoff");
    expect(area().value).toContain("[time]");
    expect(sendButton().getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(sendButton());
    expect(screen.getByText(/time before you send/)).toBeTruthy();
    expect(area().value.slice(area().selectionStart, area().selectionEnd)).toBe("[time]");
    expect(page()).toContain("Five people need you.");
    fireEvent.change(area(), { target: { value: area().value.replace("[time]", "10:30") } });
    fireEvent.click(sendButton());
    await waitFor(() => expect(page()).toContain("Four people need you."));
    // It goes through the real send, which holds it for the undo window; the margin says that it is not gone yet.
    expect(screen.getByText(/^Sending/)).toBeTruthy();
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ undoSeconds: 10 })));
  });

  it("comes back with every word when the send is undone", async () => {
    const { backend } = await open();
    await openReply("ravi-portfolio");
    fireEvent.change(area(), { target: { value: "Hi Ravi, in my own words" } });
    fireEvent.click(sendButton());
    await waitFor(() => expect(page()).toContain("Four people need you."));
    await act(async () => press("Undo"));
    await waitFor(() => expect(page()).toContain("Five people need you."));
    await waitFor(() => expect(area()?.value).toBe("Hi Ravi, in my own words"));
    // Taken back at the source, not only on the page.
    expect(backend.store.extras.sends.some((x) => x.state === "cancelled")).toBe(true);
  });

  it("keeps what was typed when the conversation is folded, and saves it on this device", async () => {
    await open();
    await openReply("ravi-portfolio");
    fireEvent.change(area(), { target: { value: "Half a thought" } });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(window.location.pathname).toBe("/home"));
    await waitFor(async () =>
      expect((await drafts.entries()).map(([, d]) => d.body)).toContain("Half a thought"),
    );
    fireEvent.click(sentence("ravi-portfolio"));
    await waitFor(() => expect(area().value).toBe("Half a thought"));
  });

  it("can be written by hand, with Akatsuki's words one press away", async () => {
    await open();
    await openReply("ravi-portfolio");
    const theirs = area().value;
    press("Write it myself");
    expect(area().value).toBe("");
    fireEvent.change(area(), { target: { value: "Mine" } });
    expect(screen.getByText("Written by you")).toBeTruthy();
    press("Let Akatsuki write it");
    await waitFor(() => expect(area().value).toBe(theirs));
    press("Write it myself");
    expect(area().value).toBe("Mine");
  });

  it("loses no word that is typed right after Write it myself", async () => {
    await open();
    await openReply("ravi-portfolio");
    press("Write it myself");
    // No waiting: the next key already belongs to the letter.
    expect(document.activeElement).toBe(area());
    expect(area().value).toBe("");
    expect(sendButton()).toBeTruthy();
  });

  it("offers its other answers in a sentence, and one press takes one", async () => {
    await open();
    await openReply("ravi-portfolio");
    const first = area().value;
    press(/^say no/i);
    await waitFor(() => expect(area().value).not.toBe(first));
    expect(area().value.length).toBeGreaterThan(40);
  });

  it("changes when it is told to, and goes back a version", async () => {
    await open();
    await openReply("ravi-portfolio");
    const first = area().value;
    await say("shorter");
    await waitFor(() => expect(replies.get("ravi-portfolio").canUndo).toBe(true));
    await waitFor(() => expect(area().value).not.toBe(first));
    press("Earlier version");
    expect(area().value).toBe(first);
  });

  it("says what went wrong and leaves two ways on", async () => {
    await open("/home", "ai-error");
    await waitFor(() => expect(sentence("ravi-portfolio")).toBeTruthy());
    fireEvent.click(sentence("ravi-portfolio"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Akatsuki could not write this."),
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    press("write it yourself");
    await waitFor(() => expect(area().value).toBe(""));
  });
});

describe("the command line", () => {
  it("shows a plan first, leaves out what is taken out, and only then changes mail", async () => {
    const { row } = await open();
    await say("archive the newsletters");
    const go = await screen.findByRole("button", { name: "Archive 6" });
    expect(row("margins-41")!.labelKeys).toContain("sys:inbox");
    press(/^Leave out Margins/);
    expect(screen.getByRole("button", { name: "Archive 5" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Archive 5" }));
    expect(go).toBeTruthy();
    await waitFor(() => expect(page()).toContain("You archived five newsletters."));
    expect(row("margins-41")!.labelKeys).toContain("sys:inbox");
    expect(row("typereport-12")!.labelKeys).not.toContain("sys:inbox");
    await say("undo");
    await waitFor(() => expect(page()).toContain("Set aside. Six newsletters"));
    expect(row("typereport-12")!.labelKeys).toContain("sys:inbox");
  });

  it("answers a person by name, and never sends", async () => {
    const { send } = await open();
    await say("tell Ravi yes but after the 5th");
    await waitFor(() => expect(window.location.pathname).toBe("/home/t/ravi-portfolio"));
    await waitFor(() => expect(area().value).toMatch(/after 5 January/));
    expect(send).not.toHaveBeenCalled();
  });

  it("does the second of two things itself instead of telling it to the person", async () => {
    const { row } = await open();
    const told = new Set<string | null>();
    const stop = replies.subscribe(() => told.add(replies.get("ravi-portfolio").instruction));
    await say("tell Ravi yes but after the 5th and archive the newsletters");
    const go = await screen.findByRole("button", { name: "Archive 6" });
    expect(screen.getByText("Then: tell Ravi yes but after the 5th.")).toBeTruthy();
    expect(row("margins-41")!.labelKeys).toContain("sys:inbox");
    await act(async () => fireEvent.click(go));
    await waitFor(() => expect(area()?.value).toMatch(/after 5 January/));
    stop();
    expect([...told].filter(Boolean)).toEqual(["yes but after the 5th"]);
    expect(row("margins-41")!.labelKeys).not.toContain("sys:inbox");
  });

  it("blocks only after a yes, and Undo unblocks as well", async () => {
    const { backend, row } = await open();
    await say("block Ravi");
    const go = await screen.findByRole("button", { name: "Block" });
    expect(backend.store.extras.rules.some((r) => r.name.startsWith("Blocked: "))).toBe(false);
    await act(async () => fireEvent.click(go));
    await waitFor(() => expect(page()).toContain("You blocked Ravi"));
    expect(backend.store.extras.rules.some((r) => r.name.startsWith("Blocked: "))).toBe(true);
    expect(row("ravi-portfolio")!.labelKeys).toContain("sys:trash");
    await act(async () => press("Undo"));
    await waitFor(() => expect(row("ravi-portfolio")!.labelKeys).toContain("sys:inbox"));
    expect(backend.store.extras.rules.some((r) => r.name.startsWith("Blocked: "))).toBe(false);
  });

  it("forwards with a clean sheet: the answer to the sender does not go to someone else", async () => {
    await open();
    await openReply("ravi-portfolio");
    const answer = area().value;
    await say("forward this to Lena");
    await waitFor(() => expect(screen.getByRole("button", { name: /^Take out Lena/ })).toBeTruthy());
    expect(area().value).toBe("");
    expect(answer).not.toBe("");
  });

  it("finds at once and writes down what it searched for", async () => {
    await open();
    await say("find files from Ines");
    await waitFor(() => expect(window.location.pathname).toBe("/search"));
    expect(await screen.findByText("Halden Press agreement, final version")).toBeTruthy();
    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: "The search in operators" }).value,
    ).toContain("from:");
  });

  it("asks where a letter should go when it could be a new one", async () => {
    await open();
    await waitFor(() => expect(page()).toContain("Tomas is waiting"));
    const tomas = [...document.querySelectorAll<HTMLElement>(".pa-today [data-thread]")].find((x) =>
      x.textContent?.startsWith("Tomas"),
    )!.dataset.thread!;
    await say("Tell Tomas dinner moves to eight");
    fireEvent.click(await screen.findByRole("button", { name: /A new letter to Tomas/ }));
    await waitFor(() => expect(window.location.pathname).toBe("/compose"));
    await waitFor(() => expect(area()?.value).toMatch(/dinner/i));
    // What was ready for the conversation is still what it was.
    expect(JSON.stringify(replies.get(tomas))).not.toMatch(/dinner/i);
    fireEvent.click(screen.getByRole("link", { name: "Akatsuki, today" }));
    await openReply(tomas);
    expect(area().value).toMatch(/^Hi both,/);
    expect(area().value).not.toMatch(/dinner/i);
  });

  it("knows the paragraphs of the page by name", async () => {
    await open();
    await say("Archive everything set aside");
    expect(await screen.findByRole("button", { name: "Archive 11" })).toBeTruthy();
  });

  it("recalls what was said with the up arrow", async () => {
    await open();
    await say("go to settings");
    await waitFor(() => expect(window.location.pathname).toBe("/settings"));
    fireEvent.keyDown(line(), { key: "ArrowUp" });
    expect(line().value).toBe("go to settings");
    fireEvent.keyDown(line(), { key: "ArrowDown" });
    expect(line().value).toBe("");
  });

  it("starts a letter whose every part can be changed", async () => {
    await open();
    await say("write to Tomas about moving dinner");
    await waitFor(() => expect(window.location.pathname).toBe("/compose"));
    await waitFor(() => expect(area()?.value).toContain("Hi Tomas"));
    expect(screen.getByRole("button", { name: /^Take out Tomas Novak/ })).toBeTruthy();
    const subject = screen.getByRole<HTMLInputElement>("textbox", { name: "Subject" });
    expect(subject.value).toBe("Moving dinner");
    fireEvent.change(subject, { target: { value: "Dinner on Friday" } });
    // It has a blank, so it does not go.
    fireEvent.click(sendButton());
    expect(window.location.pathname).toBe("/compose");
    fireEvent.change(area(), { target: { value: "Hi Tomas, dinner on Friday?" } });
    fireEvent.click(sendButton());
    await waitFor(() => expect(page()).toContain("You wrote to Tomas about “Dinner on Friday”."));
    await act(async () => press("Undo"));
    await waitFor(() => expect(window.location.pathname).toBe("/compose"));
    await waitFor(() => expect(area().value).toBe("Hi Tomas, dinner on Friday?"));
  });
});

describe("the keyboard", () => {
  it("talks to Akatsuki until a sentence is chosen; then single keys act on it", async () => {
    await open();
    await waitFor(() => expect(sentence("sofia-photos")).toBeTruthy());
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "e" });
    expect(document.activeElement).toBe(line());
    line().blur();
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(document.activeElement).toBe(sentence("ravi-portfolio"));
    fireEvent.keyDown(document.activeElement!, { key: "e" });
    await waitFor(() => expect(page()).toContain("You archived the conversation with Ravi."));
  });
});

describe("single keys", () => {
  const type = (text: string) => {
    for (const key of text) fireEvent.keyDown(document.activeElement ?? document.body, { key });
  };

  it("lets a word that begins with a key reach Akatsuki, and does nothing else", async () => {
    const { row } = await open();
    await waitFor(() => expect(sentence("ravi-portfolio")).toBeTruthy());
    sentence("ravi-portfolio").focus();
    type("ea");
    expect(line().value).toBe("ea");
    expect(row("ravi-portfolio")!.labelKeys).toContain("sys:inbox");
  });

  it("starts a letter with C from anywhere", async () => {
    await open();
    await waitFor(() => expect(sentence("ravi-portfolio")).toBeTruthy());
    sentence("ravi-portfolio").focus();
    type("c");
    await waitFor(() => expect(window.location.pathname).toBe("/compose"));
  });

  it("stands on the sentence that says so when a whole group was archived", async () => {
    await open();
    await waitFor(() => expect(page()).toContain("Set aside. Six newsletters"));
    fireEvent.click(screen.getByRole("button", { name: "Six newsletters" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive 6" }));
    expect(document.activeElement?.textContent).toBe("You archived six newsletters.");
  });

  it("undoes with Ctrl+Z while the line is empty", async () => {
    const { row } = await open();
    await openReply("ines-contract");
    press("Archive");
    await waitFor(() => expect(page()).toMatch(/^Four people need you\./));
    line().focus();
    fireEvent.keyDown(line(), { key: "z", ctrlKey: true });
    await waitFor(() => expect(row("ines-contract")!.labelKeys).toContain("sys:inbox"));
  });
});

describe("what was done, on the page", () => {
  const did = (id: string, kind: "archived" | "trashed", threadIds: string[]): DayEvent => ({
    id,
    at: 1,
    event: { kind, threadIds, names: ["Ravi"] },
    place: "needs",
    seen: {},
    undo: null,
    state: "done",
  });
  const ctx = { now: Date.UTC(2026, 11, 23), timeZone: "UTC" };

  it("is told once, by what happened last", () => {
    expect(latestOf([did("1", "archived", ["a"]), did("2", "trashed", ["a"])]).map((e) => e.id)).toEqual([
      "2",
    ]);
    expect(latestOf([did("1", "archived", ["a"]), did("2", "trashed", ["a", "b"])]).map((e) => e.id)).toEqual(
      ["2"],
    );
  });
  it("gives way when the conversation is open again", () => {
    const p = {
      kind: "needs" as const,
      sentences: [
        {
          id: "a",
          role: "person" as const,
          ink: "full" as const,
          threadIds: ["a"],
          segments: [{ text: "Ravi asks.", threadIds: ["a"] }],
        },
      ],
    };
    const out = weave([p], [did("1", "archived", ["a"])], ["a"], ctx);
    expect(out[0]!.sentences.map((s) => s.role)).toEqual(["person"]);
  });
});

it("sets quotation marks as a printer does", () => {
  expect(typeset(`Ravi's note: "yes", he said ('really')`)).toBe("Ravi’s note: “yes”, he said (‘really’)");
});

describe("the words before AI is turned on", () => {
  it("say who takes dictation, how long sound is kept and that sent mail is learned from", () => {
    const { container } = render(<ConsentWords provider={null} />);
    expect(container.textContent).toMatch(/dictate goes to OpenAI.*30 days/);
    expect(container.textContent).toMatch(/letters you send it learns/);
  });
});
