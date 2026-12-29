import { type BriefItem, briefVars, renderTranscript } from "@akatsuki/ai";
import {
  createDemoStore,
  type MockStore,
  parseDemoParams,
  READY_MAILBOX,
  SHOWCASE_NOW,
  showcaseAi,
} from "../src/index.ts";
import { letterText } from "../src/showcase/mailbox.ts";

export const memoryStore = (link = "ready", extra = {}): MockStore =>
  createDemoStore(parseDemoParams(link), {
    persist: false,
    storage: null,
    instant: true,
    now: () => SHOWCASE_NOW,
    ...extra,
  });

export const store = memoryStore();
const ctx = { store, now: SHOWCASE_NOW };

/** The transcript as the apps render it for a prompt. */
export function transcriptOf(id: string, more: { from: "me" | "them"; text: string }[] = []): string {
  const { messages } = store.thread(id)!;
  const c = READY_MAILBOX.byId.get(id)!;
  const last = messages.at(-1)!;
  return renderTranscript({
    timezone: "Europe/Zurich",
    messages: [
      ...messages.map((m, i) => ({
        from: m.from ?? null,
        to: m.to,
        date: m.date,
        text: letterText(c.letters[i]!),
      })),
      ...more.map((m, i) => ({
        from:
          m.from === "me"
            ? { name: "Sami Brandt", email: "sami@northlight.example.com" }
            : (last.from ?? null),
        to: last.to,
        date: last.date + (i + 1) * 60_000,
        text: m.text,
      })),
    ],
  });
}

export const context = (people: string[] = []) =>
  [
    "Name: Sami Brandt",
    "Addresses: sami@northlight.example.com, sami.brandt@example.org",
    ...(people.length > 0
      ? ["People in this conversation:", ...people.map((p) => `- ${p}: No earlier mail with them.`)]
      : []),
  ].join("\n");

export const briefOf = (id: string, replies = "yes") =>
  showcaseAi.object(
    "thread_brief",
    { transcript: transcriptOf(id), context: context(), today: "2026-12-23", replies },
    ctx,
  ) as {
    tldr: string;
    points: string[];
    asks: string[];
    deadlines: { text: string; due: string | null }[];
    replies: { label: string; body: string }[];
  };

export const write = (
  id: string | null,
  instruction: string,
  draft: string | null = null,
  people: string[] = [],
): string =>
  showcaseAi.text(
    "write",
    { context: context(people), instruction, transcript: id ? transcriptOf(id) : null, draft },
    ctx,
  )!;

export const object = (feature: Parameters<typeof showcaseAi.object>[0], vars: Record<string, unknown>) =>
  showcaseAi.object(feature, vars, ctx);

export function homeVars(s: MockStore) {
  const { items } = s.home(Date.parse("2026-12-23T00:00:00+01:00"));
  return briefVars({
    items: items.map(
      ({ thread: t, reason }): BriefItem => ({
        threadId: t._id,
        from: t.lastFrom ?? null,
        to: [],
        subject: t.subject,
        snippet: t.snippet,
        isBulk: t.isBulk,
        hasAttachments: t.hasAttachments,
        reason,
        at: t.lastMessageAt,
      }),
    ),
    userName: "Sami Brandt",
    timezone: "Europe/Zurich",
    now: new Date(SHOWCASE_NOW),
  });
}
