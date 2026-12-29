// Opening what was begun earlier: a draft that is a letter of its own (from this device or another one) goes back on
// the desk as that letter, a draft in a conversation opens with it, and a scheduled one is taken back first.
import type { Backend, DraftMeta, ThreadDetail, ThreadRow } from "../../backend/types.ts";
import { htmlToMarkdown } from "../../compose/editorMarkdown.ts";
import { type LocalDraft, newDraft } from "../../compose/model.ts";
import { uuidv7 } from "../../lib/ids.ts";
import { localDrafts } from "./desk.ts";
import { resumeLetter } from "./letter.ts";
import type { Mail } from "./mail.tsx";

type How = Pick<Mail, "accounts" | "identities" | "myEmails"> & { backend: Backend };

/** Nothing but a draft is in it: it is a letter, not a conversation. */
export const isLetter = (d: Pick<ThreadDetail, "messages">): boolean =>
  d.messages.length > 0 && d.messages.every((x) => x.isDraft);

const copyHere = async (clientDraftId: string): Promise<LocalDraft | null> =>
  (await localDrafts()
    .get(clientDraftId)
    .catch(() => null)) ?? null;

/** Lays the letter a thread consists of on the desk. The page to go to is /compose. */
export async function openLetterThread(
  detail: ThreadDetail,
  how: How,
  metas: readonly DraftMeta[] | undefined,
): Promise<void> {
  const message = detail.messages.findLast((x) => x.isDraft)!;
  const meta = metas?.find(
    (d) => d.rfcMessageId === message.rfcMessageId || d.providerMessageId === message.providerMessageId,
  );
  // This device has it word for word, with files and all.
  const here = meta && (await copyHere(meta.clientDraftId));
  if (here && here.version >= meta.version) return resumeLetter(here);
  const clientDraftId = meta?.clientDraftId ?? uuidv7();
  const a = await how.backend.worker.adoptDraft(clientDraftId, message._id);
  resumeLetter({
    ...newDraft(how, { accountId: a.draft.accountId }),
    clientDraftId,
    accountId: a.draft.accountId,
    identityEmail: a.draft.identityEmail,
    to: a.draft.to,
    cc: a.draft.cc,
    bcc: a.draft.bcc,
    showCc: a.draft.cc.length > 0,
    showBcc: a.draft.bcc.length > 0,
    subject: a.draft.subject,
    body: a.draft.html ? htmlToMarkdown(a.draft.html) : a.draft.text,
    version: a.version,
  });
}

/**
 * Finds the message behind a scheduled send that was just taken back. Returns the conversation it belongs to, or
 * null when it is a letter of its own, which is then on the desk.
 */
export async function reopenScheduled(
  meta: DraftMeta,
  drafts: readonly ThreadRow[],
  how: How,
): Promise<string | null> {
  const here = await copyHere(meta.clientDraftId);
  if (here) {
    if (here.mode !== "new" && here.threadId) return here.threadId;
    resumeLetter(here);
    return null;
  }
  const near = drafts.filter((r) => r.accountId === meta.accountId && r.subject === meta.subject);
  for (const id of new Set([
    ...(meta.threadId ? [meta.threadId] : []),
    ...near.slice(0, 8).map((r) => r._id),
  ])) {
    const detail = await how.backend.fetchThread(id);
    if (!detail?.messages.some((x) => x.isDraft && x.rfcMessageId === meta.rfcMessageId)) continue;
    if (!isLetter(detail)) return id;
    await openLetterThread(detail, how, [meta]);
    return null;
  }
  throw new Error("Its text did not load. It is in Drafts.");
}
