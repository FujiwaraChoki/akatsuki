// The promise of the reply store, under any interleaving of briefs, revisions, stances, sending and typing: a word
// the person typed is always still somewhere they can get back to, and an untouched reply answers the newest message.
import type { BriefState } from "@akatsuki/ai";
import { describe, expect, it } from "vitest";
import { createReplyStore, type ReplyStore } from "../src/reply.ts";
import { brief, delta, done, failure, pipe } from "./fixtures.ts";

const K = "t";
/** Lets the store read what was pushed. Timers would make this slow. */
const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const LABELS = ["Accept", "Ask for a new date", "Decline"];

function random(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

const bodies = (stamp: number) =>
  LABELS.map((label) => ({ label, body: `${label}, answer to ${stamp}. Bye.` }));
function briefAt(stamp: number, progress: number): BriefState {
  if (progress === 3) return { status: "done", brief: brief({ replies: bodies(stamp) }) };
  const replies = bodies(stamp).slice(0, progress + 1);
  replies[progress]!.body = replies[progress]!.body.slice(0, 9);
  return { status: "running", brief: brief({ replies }) };
}

/** A stance cut off by `briefAt`. */
const HALF = /^(?:Accept, a|Ask for a|Decline, )$/;

/** Every text the person can reach from here with the buttons of the sheet. */
function reachable(s: ReplyStore): string {
  const out = new Set<string>();
  const look = () => {
    for (const side of [s.writeMyself, s.letAkatsukiWrite]) {
      side(K);
      while (s.get(K).canRedo) s.redo(K);
      out.add(s.get(K).text);
      while (s.get(K).canUndo) {
        s.undo(K);
        out.add(s.get(K).text);
      }
    }
    for (const i of LABELS.keys()) {
      s.choose(K, i);
      out.add(s.get(K).text);
    }
  };
  s.stop(K);
  look();
  while (s.restore(K)) look();
  return [...out].join("\n");
}

async function play(seed: number) {
  const pick = random(seed);
  const s = createReplyStore();
  const log: string[] = [];
  const half: string[] = [];
  let stamp = 1;
  let typed: string[] = [];
  /** What `restore` would bring back. Sending something else is the end of both. */
  let thrown: string[] = [];
  let sent: string[] = [];
  let word = 0;
  let stream: ReturnType<typeof pipe> | null = null;
  const ops: Record<string, () => void> = {
    type: () => {
      const w = `word${++word}x`;
      typed.push(w);
      s.edit(K, `${s.get(K).text} ${w}`);
    },
    brief: () => s.seed(K, String(stamp), briefAt(stamp, pick(4))),
    briefDone: () => s.seed(K, String(stamp), briefAt(stamp, 3)),
    briefFails: () =>
      s.seed(K, String(stamp), { status: "error", code: "x", message: "No.", retryable: true }),
    newMessage: () => s.seed(K, String(++stamp), briefAt(stamp, pick(4))),
    choose: () => s.choose(K, pick(3)),
    revise: () => {
      const p = pipe();
      stream = p;
      void s.revise(K, "shorter", p.run);
    },
    delta: () => stream?.push(delta("Some words ")),
    reviseDone: () => stream?.push(done("A shorter answer.")),
    reviseFails: () => stream?.push(failure("No.")),
    retry: () => void s.retry(K),
    stop: () => s.stop(K),
    undo: () => s.undo(K),
    redo: () => s.redo(K),
    mine: () => s.writeMyself(K),
    theirs: () => s.letAkatsukiWrite(K),
    off: () => s.turnOff(K),
    on: () => s.begin(K),
    load: () => s.load(K, { text: "A saved draft.", author: pick(2) ? "you" : "akatsuki" }),
    sent: () => {
      if (s.get(K).sent) return;
      s.sent(K);
      typed = typed.filter((w) => !thrown.includes(w) && !sent.includes(w));
      thrown = [];
      sent = [...typed];
    },
    discard: () => {
      if (thrown.length > 0) return;
      s.discard(K);
      thrown = [...typed];
    },
    restore: () => {
      s.restore(K);
      if (thrown.length > 0) thrown = [];
      else sent = [];
    },
  };
  const names = Object.keys(ops);
  for (let i = 0; i < 30; i++) {
    const name = pick(3) === 0 ? "type" : names[pick(names.length)]!;
    log.push(name);
    ops[name]!();
    if (pick(2)) await settle();
    const r = s.get(K);
    if (r.status === "ready" && !r.edited && HALF.test(r.text)) half.push(`${name}: ${r.text}`);
  }
  await settle();
  const found = reachable(s);
  return { lost: typed.filter((w) => !found.includes(w)), half, log };
}

describe("any interleaving", () => {
  it("keeps every typed word within reach, and never calls half a reply ready", async () => {
    for (let seed = 1; seed <= 1500; seed++) {
      const { lost, half, log } = await play(seed);
      expect(lost, `seed ${seed}: ${log.join(" ")}`).toEqual([]);
      expect(half, `seed ${seed}: ${log.join(" ")}`).toEqual([]);
    }
  });
});
