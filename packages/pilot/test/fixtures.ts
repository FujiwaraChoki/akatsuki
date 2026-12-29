import type { ThreadBrief } from "@akatsuki/ai";
import type { AaspEvent } from "@akatsuki/wire/aasp";
import type { CommandContext } from "../src/command.ts";
import type { PlanContext } from "../src/plan.ts";
import type { Addr, PilotRow } from "../src/types.ts";

export const TZ = "Europe/Zurich";
/** Tuesday 22 December 2026, 10:00 in Zurich. */
export const NOW = Date.parse("2026-12-22T09:00:00Z");
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const ME = new Set(["sami@example.com"]);

export const P = {
  ravi: { name: "Ravi Menon", email: "ravi@studio.example" },
  lena: { name: "Lena Fischer", email: "lena@fischer.example" },
  mara: { name: "Mara Keller", email: "mara@keller.example" },
  tomas: { name: "Tomas Novak", email: "tomas@novak.example" },
  aiko: { name: "Aiko Tanaka", email: "aiko@tanaka.example" },
  sofiaR: { name: "Sofia Rossi", email: "sofia@rossi.example" },
  sofiaL: { name: "Sofia Lind", email: "sofia.lind@lind.example" },
} satisfies Record<string, Addr>;

export const PEOPLE: Addr[] = Object.values(P);
export const LABELS = [
  { _id: "lab1", name: "Taxes" },
  { _id: "lab2", name: "House move" },
];

export const command = (extra: Partial<CommandContext> = {}): CommandContext => ({
  people: PEOPLE,
  labels: LABELS,
  now: NOW,
  timeZone: TZ,
  ...extra,
});
export const openRavi = { threadId: "ravi", people: [P.ravi] };
export const planning = <T extends PilotRow>(extra: Partial<PlanContext<T>> = {}): PlanContext<T> => ({
  ...command(),
  myEmails: ME,
  ...extra,
});

export const row = (id: string, from: Addr, extra: Partial<PilotRow> = {}): PilotRow => ({
  _id: id,
  subject: `About ${id}`,
  snippet: "",
  participants: [from, { email: "sami@example.com" }],
  lastFrom: from,
  lastMessageAt: NOW - HOUR,
  unreadCount: 1,
  isBulk: false,
  labelKeys: ["sys:inbox", "sys:unread"],
  ...extra,
});

export const bulk = (id: string, name: string, category?: string, extra: Partial<PilotRow> = {}): PilotRow =>
  row(
    id,
    { name, email: `news@${name.toLowerCase().replace(/\W+/g, "")}.example` },
    { isBulk: true, ...(category && { triage: { category, needsReply: false } }), ...extra },
  );

export const brief = (extra: Partial<ThreadBrief> = {}): ThreadBrief => ({
  tldr: "",
  points: [],
  asks: [],
  deadlines: [],
  replies: [],
  ...extra,
});

export const REPLIES = [
  { label: "Accept", body: "Hi Ravi,\n\nYes, happy to.\n\nSami" },
  { label: "Ask for a new date", body: "Hi Ravi,\n\nCould we do [time] instead?\n\nSami" },
  { label: "Decline", body: "Hi Ravi,\n\nI have to pass.\n\nSami" },
];

export const delta = (text: string): AaspEvent => ({ event: "delta", data: { text } });
export const done = (text: string | null): AaspEvent => ({
  event: "done",
  data: { text, object: null, usage: { inputTokens: 0, outputTokens: 0 }, finishReason: "stop" },
});
export const failure = (message: string, retryable = true): AaspEvent => ({
  event: "error",
  data: { code: "rate_limited", message, retryable } as never,
});

/** A stream the test feeds by hand. */
export function pipe() {
  const queue: (AaspEvent | null | Error)[] = [];
  let wake: () => void = () => {};
  let signal: AbortSignal | undefined;
  let draft: string | undefined;
  return {
    push(...events: (AaspEvent | null | Error)[]) {
      queue.push(...events);
      wake();
      return tick();
    },
    get aborted() {
      return signal?.aborted ?? false;
    },
    get draft() {
      return draft;
    },
    async *run(s: AbortSignal, d: string): AsyncGenerator<AaspEvent> {
      signal = s;
      draft = d;
      for (;;) {
        while (queue.length > 0) {
          const e = queue.shift()!;
          if (e === null) return;
          if (e instanceof Error) throw e;
          yield e;
        }
        await new Promise<void>((r) => {
          wake = r;
        });
      }
    },
  };
}
export const tick = () => new Promise<void>((r) => setTimeout(r, 0));
