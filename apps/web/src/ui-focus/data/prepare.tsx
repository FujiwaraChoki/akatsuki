// Conversations are read and answered before they are on screen. One invisible `Prepare` per conversation loads its
// messages, runs the thread brief (once per state of the conversation, kept on this device: ai/Brief.tsx has the same
// rules for the current interface) and feeds the answers into the reply store.

import { useStore } from "@akatsuki/pilot/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { briefStore } from "../../ai/Brief.tsx";
import { correspondentsFor, otherAddresses } from "../../ai/memory.ts";
import { ensureBodies, threadForAi } from "../../ai/thread.ts";
import type { CorrespondentView, ThreadDetail, ThreadId } from "../../backend/types.ts";
import { type Mailbox, useMailbox } from "./mailbox.tsx";
import { briefs, replies, retries, wanted } from "./stores.ts";

const AT_ONCE = 3;
const AHEAD = 12;

/** Prepares `ids` in order, a few at a time. */
export function Preparer({ ids }: { ids: readonly string[] }) {
  const done = useStore(briefs);
  let room = AT_ONCE;
  const now = [...new Set(ids)].slice(0, AHEAD).filter((id) => {
    const status = done.get(id)?.state.status;
    return status === "done" || status === "error" || room-- > 0;
  });
  return now.map((id) => <Prepare key={id} threadId={id} />);
}

/** Who the conversation is with, newest first, for what Akatsuki knows about them. */
export function peopleOf(detail: ThreadDetail, mb: Mailbox) {
  return otherAddresses(
    detail.messages
      .filter((x) => !x.isDraft)
      .reverse()
      .flatMap((x) => [...(x.from ? [x.from] : []), ...x.to, ...x.cc]),
    mb.mem.person.addresses,
  );
}

/** What the account knows about the people of a conversation, kept for "Say what to change". */
export const knownPeople = new Map<string, CorrespondentView[]>();

const Prepare = memo(function Prepare({ threadId }: { threadId: string }) {
  const mb = useMailbox();
  const detail = mb.backend.useThread(threadId as ThreadId);
  return detail ? <PrepareThread detail={detail} mb={mb} /> : null;
});

function PrepareThread({ detail, mb }: { detail: ThreadDetail; mb: Mailbox }) {
  const { ai, mem, loader, tz } = mb;
  const id = detail.thread._id;
  const mod = ai.ai;
  const messages = useMemo(() => detail.messages.filter((x) => !x.isDraft), [detail.messages]);
  const people = useMemo(() => peopleOf(detail, mb), [detail, mb]);
  const known = mb.backend.useCorrespondents(people.length > 0 ? people.map((p) => p.email) : null);
  if (known) knownPeople.set(id, known);
  const asked = useStore(wanted).has(id);
  const status = ai.status("thread_brief");
  const consent = ai.settings.consent;
  const proactive = !!mod?.proactiveAllowed(consent as never);
  const last = messages.at(-1);
  const lastId = last?._id;
  const count = messages.length;
  const triage = detail.thread.triage ?? null;
  const can = status === "ready" && !!mod && (proactive || asked);
  const go =
    can && !!last && mem.status !== "loading" && !mb.offline && (known !== undefined || !people.length);

  const now = useRef({ detail, people, known, mb });
  now.current = { detail, people, known, mb };
  const [stamp, setStamp] = useState<string | null>(null);

  // The messages are on the device before the conversation is, with or without Akatsuki.
  useEffect(() => {
    if (lastId) void ensureBodies(loader, now.current.detail);
  }, [loader, lastId]);

  // The sheet knows from the first moment whether something is being written.
  useEffect(() => {
    if (status === "loading") return;
    if (can) {
      if (asked || last?.isOutbound === false) replies.begin(id);
    } else replies.turnOff(id);
  }, [status, can, asked, id, last?.isOutbound]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the conversation's state, not object identity
  useEffect(() => {
    if (!go || !mod || !lastId) return;
    let alive = true;
    const run = (replyToo: boolean) => (signal: AbortSignal) => {
      const at = now.current;
      return at.mb.ai.run(
        "thread_brief",
        mod.threadBriefVars({
          thread: threadForAi(at.detail, loader, tz),
          replies: replyToo,
          person: at.mb.mem.person,
          memory: at.mb.mem.memory,
          correspondents: correspondentsFor(at.people, at.known),
        }),
        signal,
      );
    };
    void (async () => {
      await ensureBodies(loader, now.current.detail);
      if (!alive) return;
      const thread = threadForAi(now.current.detail, loader, tz);
      const lastFromSelf = !!last?.isOutbound;
      const plan = asked
        ? { run: true, replies: true }
        : mod.briefPlan({
            consent: consent as never,
            messageCount: count,
            lastFromSelf,
            textChars: thread.messages.reduce((n, x) => n + x.text.length, 0),
            triage,
          });
      if (!plan.run) return replies.turnOff(id);
      const s = mod.briefStamp({ lastMessageId: lastId, messageCount: count }, plan.replies, mem.person.name);
      retries.set(id, () => briefStore(mod).retry(id, s, run(plan.replies)));
      briefStore(mod).ensure(id, s, run(plan.replies));
      setStamp(s);
    })();
    return () => {
      alive = false;
    };
  }, [go, mod, id, lastId, count, asked, triage?.category, triage?.needsReply, mem.person.name]);

  useEffect(() => {
    if (!mod || !stamp) return;
    const store = briefStore(mod);
    const feed = () => {
      const state = store.get(id, stamp);
      if (state.status === "idle") return;
      if (briefs.get().get(id)?.state !== state) briefs.set((all) => new Map(all).set(id, { stamp, state }));
      replies.seed(id, stamp, state, { sender: now.current.mb.mem.person.name });
    };
    feed();
    return store.subscribe(feed);
  }, [mod, stamp, id]);
  return null;
}
