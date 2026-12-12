// Home's inline reply (D-140): Send builds the same reply the composer would (vm/compose `composeFromThread`,
// from the user's default identity on the thread's account) and sends it through the composer's send path, with
// the same "Sending… Undo" toast. "Open in composer" hands the text to the full composer as a reply draft.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { router } from "expo-router";
import type { MailState } from "../state/mail";
import { type SendResult, startSend } from "../state/sendQueue";
import { composeFromThread, validateCompose } from "../vm/compose";
import { convex } from "./clients";
import { getDeviceId } from "./device";
import { newClientId } from "./ids";

/** Resolves only after the send queue reports its outcome. Setup errors reject before dispatch. */
export async function sendQuickReply(threadId: string, text: string, mail: MailState): Promise<SendResult> {
  if (!convex) throw new Error("Akatsuki is not configured in this build.");
  const data = await convex.query(api.mail.getThread, { threadId: threadId as Id<"threads"> });
  if (!data) throw new Error("This conversation is gone.");
  const identity =
    mail.identities.find((i) => i.accountId === data.account._id && i.isDefault) ??
    mail.identities.find((i) => i.accountId === data.account._id);
  const state = composeFromThread("reply", {
    clientDraftId: newClientId(),
    threadId,
    subject: data.thread.subject,
    messages: data.messages,
    selfEmails: mail.selfEmails,
    identityEmail: identity?.email ?? data.account.email,
  });
  state.text = text;
  const problems = validateCompose(state);
  if (problems.errors.length > 0) throw new Error(problems.errors[0]);
  const deviceId = await getDeviceId();
  return new Promise((resolve) => {
    startSend(state, {
      deviceId,
      undoSeconds: mail.prefs?.undoSendSeconds ?? 10,
      timeZone: mail.timeZone,
      onOutcome: resolve,
    });
  });
}

/** The full composer, replying to the thread, starting with `text`. */
export function openReplyInComposer(threadId: string, text: string): void {
  router.push({ pathname: "/compose", params: { kind: "reply", threadId, ...(text ? { body: text } : {}) } });
}
