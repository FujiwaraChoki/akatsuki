// Runs the `write` feature for a reply or a new letter: the request the current composer makes (transcript of the
// bodies on this phone, who the people are, what Akatsuki remembers), as the stream the reply store takes.
import { type AaspEvent, AiFeatureError, runFeature, writeVars } from "@akatsuki/ai";
import { senderName } from "@akatsuki/ai/sender";
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { router } from "expo-router";
import { useCallback } from "react";
import { aiStatusText, useAiEnv } from "../../src/lib/ai";
import { cachedBody } from "../../src/lib/bodies";
import { convex } from "../../src/lib/clients";
import { useMemory } from "../../src/lib/memory";
import { useMail } from "../../src/state/mail";
import { showToast } from "../../src/state/toasts";
import { correspondentsFor, personOf, threadPeople } from "../../src/vm/assistant";
import { threadForAi } from "../../src/vm/threadAi";
import type { ReviseResult, WriteRun } from "./pilot";
import { letters, replies } from "./state";

/**
 * Without AI the line still takes words: what was to be said is the letter, as it was typed. A letter that is already
 * there is left alone, because "shorter" is not something to write into it.
 */
export function takeWords(key: string, words: string): ReviseResult {
  if (replies.get(key).text.trim())
    showToast({
      id: "off",
      text: "Akatsuki is turned off, so your letter is unchanged.",
      actions: [
        {
          label: "Settings",
          run: () => router.navigate({ pathname: "/settings", params: { at: "ai" } }),
        },
      ],
    });
  else {
    replies.writeMyself(key);
    replies.edit(key, words.charAt(0).toUpperCase() + words.slice(1));
  }
  return "replaced";
}

export function useWriter() {
  const ai = useAiEnv();
  const status = ai.quickStatus("write");
  const off = status !== "ready" && status !== "loading";
  const mail = useMail();
  const { memory } = useMemory();
  const persist = mail.prefs?.cacheBodiesOnDevice ?? true;
  const { selfEmails, timeZone, identities } = mail;

  const revise = useCallback(
    (key: string, instruction: string): Promise<ReviseResult> => {
      if (off) return Promise.resolve(takeWords(key, instruction));
      const letter = letters.get(key);
      const sender =
        ai.userName ||
        senderName(
          identities.find((i) => i.accountId === letter?.accountId && i.email === letter?.identityEmail)
            ?.name,
        );
      const run: WriteRun = (signal, draft) =>
        (async function* (): AsyncGenerator<AaspEvent> {
          const status = await ai.check("write");
          if (status !== "ready") throw new AiFeatureError("not_ready", aiStatusText(status), false);
          const threadId = letters.get(key)?.threadId;
          const detail =
            threadId && convex
              ? await convex
                  .query(api.mail.getThread, { threadId: threadId as Id<"threads"> })
                  .catch(() => null)
              : null;
          const messages = (detail?.messages ?? []).filter((m) => !m.isDraft);
          const bodies = await Promise.all(
            messages.map((m) => cachedBody(m._id as string, persist).catch(() => null)),
          );
          const now = letters.get(key);
          const people = threadPeople(
            messages.length > 0 ? messages : [{ to: [...(now?.to ?? []), ...(now?.cc ?? [])] }],
            selfEmails,
          );
          const known =
            people.length > 0 && convex
              ? await convex
                  .query(api.vault.correspondents, { emails: people.map((x) => x.email) })
                  .catch(() => null)
              : null;
          const vars = writeVars({
            instruction,
            thread:
              messages.length > 0
                ? threadForAi(
                    messages.map((m) => ({
                      from: m.from ?? null,
                      to: m.to,
                      cc: m.cc,
                      date: m.date,
                      snippet: m.snippet,
                    })),
                    (i) => bodies[i] ?? null,
                    timeZone,
                  )
                : null,
            draft: draft.trim() ? draft : null,
            person: personOf(sender, selfEmails),
            memory,
            correspondents: correspondentsFor(people, known),
          });
          yield* runFeature("write", vars, await ai.context(signal));
        })();
      return replies.revise(key, instruction, run, { sender });
    },
    [ai, off, identities, selfEmails, timeZone, memory, persist],
  );

  return { revise, status, off, egress: ai.egress("write"), userName: ai.userName };
}
