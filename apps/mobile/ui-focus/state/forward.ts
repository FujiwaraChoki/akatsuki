// Forwarding: a new letter that carries their last message. Nothing is saved until the person writes or names someone.
import { letterKey } from "@akatsuki/pilot";
import { router } from "expo-router";
import { newClientId } from "../../src/lib/ids";
import type { MailState } from "../../src/state/mail";
import { composeFromThread, type MessageMetaLike } from "../../src/vm/compose";
import { letters } from "./stores";

export function startForward(
  t: { _id: string; accountId: string; subject: string },
  messages: readonly MessageMetaLike[],
  mail: Pick<MailState, "identities" | "selfEmails">,
): void {
  const mine = mail.identities.filter((i) => i.accountId === t.accountId);
  const clientDraftId = newClientId();
  letters.take(
    letterKey(clientDraftId),
    composeFromThread("forward", {
      clientDraftId,
      threadId: t._id,
      subject: t.subject,
      messages,
      selfEmails: mail.selfEmails,
      identityEmail: (mine.find((i) => i.isDefault) ?? mine[0])?.email ?? null,
    }),
  );
  router.push({ pathname: "/new", params: { letter: clientDraftId } });
}
