// "Say what to change": runs the `write` feature on the text of a letter, with the conversation, the people and what
// Akatsuki remembers as context. The reply store streams the result into the paper and can always go back.
import { runFeature, writeVars } from "@akatsuki/ai";
import { senderName } from "@akatsuki/ai/sender";
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import type { ReviseResult, WriteRun } from "@akatsuki/pilot";
import { useCallback, useMemo } from "react";
import { aiStatusText, useAiEnv } from "../../src/lib/ai";
import { cachedBody } from "../../src/lib/bodies";
import { convex } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import { useMemory } from "../../src/lib/memory";
import { useMail } from "../../src/state/mail";
import { correspondentsFor, personOf, threadPeople } from "../../src/vm/assistant";
import { threadForAi } from "../../src/vm/threadAi";
import { letters, replies } from "./stores";

export interface Writer {
  /** Changes the text for `key`, or writes it when there is none. A sentence when it cannot run here, else null. */
  revise(key: string, instruction: string): Promise<{ problem: string } | { result: ReviseResult }>;
  egress: string | null;
}

export function useWriter(): Writer {
  const mail = useMail();
  const ai = useAiEnv();
  const { memory } = useMemory();
  const persist = mail.prefs?.cacheBodiesOnDevice ?? true;
  const { timeZone, selfEmails, identities } = mail;

  const transcript = useCallback(
    async (threadId: string) => {
      const detail = await convex
        ?.query(api.mail.getThread, { threadId: threadId as Id<"threads"> })
        .catch(() => null);
      if (!detail) return null;
      const list = detail.messages.filter((m) => !m.isDraft);
      const bodies = await Promise.all(list.map((m) => cachedBody(m._id, persist).catch(() => null)));
      return {
        thread: threadForAi(
          list.map((m) => ({ from: m.from ?? null, to: m.to, cc: m.cc, date: m.date, snippet: m.snippet })),
          (i) => bodies[i] ?? null,
          timeZone,
        ),
        people: threadPeople(list, selfEmails),
      };
    },
    [persist, timeZone, selfEmails],
  );

  const revise = useCallback<Writer["revise"]>(
    async (key, instruction) => {
      let status: Awaited<ReturnType<typeof ai.check>>;
      try {
        status = await ai.check("write");
      } catch (e) {
        return { problem: errorText(e) };
      }
      if (status !== "ready") return { problem: aiStatusText(status) };
      const compose = letters.get(key)?.compose;
      const sender =
        ai.userName ||
        senderName(
          identities.find((i) => i.accountId === compose?.accountId && i.email === compose?.identityEmail)
            ?.name,
        );
      const run: WriteRun = (signal, draft) =>
        (async function* () {
          const about = compose?.threadId ? await transcript(compose.threadId) : null;
          const people = about?.people.length
            ? about.people
            : threadPeople([{ to: [...(compose?.to ?? []), ...(compose?.cc ?? [])] }], selfEmails);
          const rows = people.length
            ? await convex
                ?.query(api.vault.correspondents, { emails: people.map((p) => p.email) })
                .catch(() => null)
            : null;
          const vars = writeVars({
            instruction,
            thread: about?.thread ?? null,
            draft: draft.trim() ? draft : null,
            person: personOf(sender, selfEmails),
            memory,
            correspondents: correspondentsFor(people, rows ?? null),
          });
          yield* runFeature("write", vars, await ai.context(signal));
        })();
      return { result: await replies.revise(key, instruction, run, { sender }) };
    },
    [ai, identities, selfEmails, memory, transcript],
  );
  const egress = ai.egress("write");
  return useMemo(() => ({ revise, egress }), [revise, egress]);
}
