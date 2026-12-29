// Opens a draft of the provider's Drafts folder as a letter that can be written on. A draft inside a conversation opens
// there; one that stands alone opens as a new letter.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { router } from "expo-router";
import { convex, requireWorker } from "../../src/lib/clients";
import { newClientId } from "../../src/lib/ids";
import { type ComposeState, emptyCompose } from "../../src/vm/compose";
import { htmlToText } from "../../src/vm/threadAi";
import { letterKey } from "./pilot";
import { adopt, adopted, letters, replies } from "./state";

/** `base` with what the provider has: people, subject, words. */
export async function adoptInto(base: ComposeState, messageId: string): Promise<ComposeState> {
  const r = await requireWorker().adoptDraft(base.clientDraftId, messageId as Id<"messages">);
  const { draft } = r;
  return {
    ...base,
    accountId: draft.accountId,
    identityEmail: draft.identityEmail,
    to: [...draft.to],
    cc: [...draft.cc],
    bcc: [...draft.bcc],
    showCcBcc: draft.cc.length + draft.bcc.length > 0,
    subject: draft.subject,
    text: draft.html ? htmlToText(draft.html) : draft.text,
    ...(draft.inReplyToMessageId ? { inReplyToMessageId: draft.inReplyToMessageId } : {}),
    baseVersion: r.version,
  };
}

export async function openDraft(threadId: string): Promise<void> {
  const data = await convex?.query(api.mail.getThread, { threadId: threadId as Id<"threads"> });
  const draft = data?.messages.findLast((m) => m.isDraft);
  if (!draft || data?.messages.some((m) => !m.isDraft))
    return router.navigate({ pathname: "/thread/[threadId]", params: { threadId } });
  const id = newClientId();
  const key = adopted.get()[threadId] ?? letterKey(id);
  await letters.open(key, async () => {
    const letter = await adoptInto(emptyCompose(id, null, null), draft._id);
    replies.load(key, { text: letter.text, author: "you" });
    return letter;
  });
  adopt(threadId, key);
  router.navigate({ pathname: "/compose", params: { letter: key } });
}
