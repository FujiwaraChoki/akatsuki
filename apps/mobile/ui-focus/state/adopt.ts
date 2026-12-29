import { api } from "@akatsuki/convex";
import type { DraftContent } from "@akatsuki/wire";
import { convex, requireWorker } from "../../src/lib/clients";
import { kvGet } from "../../src/lib/db";
import { newClientId } from "../../src/lib/ids";
import type { ComposeAttachment, ComposeState } from "../../src/vm/compose";
import { savedKey } from "../logic/letters";
import { letters } from "./stores";

export type Detail = NonNullable<(typeof api.mail.getThread)["_returnType"]>;
export type Message = Detail["messages"][number];

/** The provider's copy as a letter of ours. */
export async function adopt(clientDraftId: string, m: Message, detail: Detail): Promise<ComposeState> {
  const { draft, version } = await requireWorker().adoptDraft(clientDraftId, m._id);
  const answers = detail.messages.some((x) => !x.isDraft);
  return {
    clientDraftId,
    kind: answers ? "reply" : "new",
    accountId: draft.accountId,
    identityEmail: draft.identityEmail,
    to: draft.to,
    cc: draft.cc,
    bcc: draft.bcc,
    pending: { to: "", cc: "", bcc: "" },
    showCcBcc: draft.cc.length + draft.bcc.length > 0,
    subject: draft.subject,
    text: draft.text,
    ...(draft.inReplyToMessageId && { inReplyToMessageId: draft.inReplyToMessageId }),
    ...(draft.forwardOfMessageId && { forwardOfMessageId: draft.forwardOfMessageId }),
    ...(answers && { threadId: detail.thread._id }),
    baseVersion: version,
    attachments: await filesOf(draft.attachments),
  };
}

/** The files of a draft stay where they are; the letter only names them. */
async function filesOf(files: DraftContent["attachments"]): Promise<ComposeAttachment[]> {
  const inside = [...new Set(files.flatMap((a) => ("fromMessageId" in a ? [a.fromMessageId] : [])))];
  const bodies = await Promise.all(
    inside.map((id) =>
      requireWorker()
        .getMessage(id)
        .catch(() => null),
    ),
  );
  return files.map((a, i) => {
    const file =
      "fromMessageId" in a
        ? bodies.find((b) => b?.messageId === a.fromMessageId)?.attachments.find((x) => x.partId === a.partId)
        : undefined;
    return {
      key: "uploadId" in a ? a.uploadId : `${a.fromMessageId}:${a.partId}`,
      filename: file?.filename || `File ${i + 1}`,
      size: file?.size ?? 0,
      mimeType: file?.mimeType ?? "application/octet-stream",
      status: "ready",
      ...("uploadId" in a
        ? { uploadId: a.uploadId }
        : { from: { messageId: a.fromMessageId, partId: a.partId } }),
    };
  });
}

export const plain = (id: string | undefined) => id?.replace(/^<|>$/g, "");

/** Whether this device has the text already: open now, or kept from before. */
export async function here(key: string): Promise<boolean> {
  return !!letters.get(key)?.touched || !!(await kvGet(savedKey(key)).catch(() => null));
}

const adopting = new Set<string>();

/**
 * A conversation may hold an answer begun elsewhere. It goes on the paper instead of a written one, unless this
 * device has its own words, or the draft is older than the last answer that was sent.
 */
export async function adoptReply(detail: Detail): Promise<void> {
  const key = detail.thread._id as string;
  const draft = detail.messages.findLast((x) => x.isDraft);
  if (!draft || adopting.has(key)) return;
  const sent = detail.messages.findLast((x) => x.isOutbound && !x.isDraft);
  if (sent && sent.date > draft.date) return;
  adopting.add(key);
  try {
    if (await here(key)) return;
    const metas = await convex?.query(api.drafts.list, { paginationOpts: { numItems: 50, cursor: null } });
    const own = metas?.page.find((m) => plain(m.rfcMessageId) === plain(draft.rfcMessageId));
    const state = await adopt(own?.clientDraftId ?? newClientId(), draft, detail);
    // Typing may have begun while the draft was read.
    if (!letters.get(key)?.touched) letters.take(key, { ...state, kind: "replyAll" });
  } catch {
    adopting.delete(key);
  }
}
