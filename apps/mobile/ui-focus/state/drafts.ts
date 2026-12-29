// Drafts, wherever they were begun: typed on this device, saved by Akatsuki on another one, or written in the
// provider's own app. Opening one puts it on the paper; deleting one waits until Undo is over.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { cleanSubject, createStore, letterKey } from "@akatsuki/pilot";
import { router } from "expo-router";
import { convex } from "../../src/lib/clients";
import { newClientId } from "../../src/lib/ids";
import { UNDO_MS } from "../../src/state/actions";
import type { ComposeState } from "../../src/vm/compose";
import type { DraftMetaLike, DraftRow, LocalDraft } from "../logic/mail";
import { complain, say } from "./actions";
import { adopt, adoptReply, here, plain } from "./adopt";
import { kept, letters, replies } from "./stores";

const NOT_HERE = "This draft is still on its way from your other device. Try again in a moment.";

/** Finds a draft of Akatsuki's at the provider: in its conversation, or among the provider's drafts. */
async function findMessage(meta: DraftMetaLike & { rfcMessageId?: string }, thread: string | undefined) {
  const look = async (threadId: string) => {
    const detail = await convex?.query(api.mail.getThread, { threadId: threadId as Id<"threads"> });
    const message = detail?.messages.findLast(
      (x) => x.isDraft && (!meta.rfcMessageId || plain(x.rfcMessageId) === plain(meta.rfcMessageId)),
    );
    return detail && message ? { detail, message } : null;
  };
  const known = thread ?? meta.threadId;
  if (known) return look(known);
  const page = await convex?.query(api.mail.listThreads, {
    view: { labelKey: "sys:drafts", accountId: meta.accountId as Id<"mailAccounts"> },
    paginationOpts: { numItems: 50, cursor: null },
  });
  for (const t of page?.page ?? []) {
    if (cleanSubject(t.subject) !== cleanSubject(meta.subject)) continue;
    const found = await look(t._id);
    if (found) return found;
  }
  return null;
}

const goTo = (key: string, clientDraftId: string, threadId?: string) => {
  if (threadId && key === threadId) router.push({ pathname: "/thread/[id]", params: { id: threadId } });
  else router.push({ pathname: "/new", params: { letter: clientDraftId } });
};

const opening = new Set<string>();

/** Opens a draft on the paper it belongs on: a reply in its conversation, anything else as a new message. */
export async function openDraft(row: DraftRow): Promise<void> {
  if (opening.has(row._id)) return;
  opening.add(row._id);
  try {
    const { local, meta, thread } = row;
    if (local) return goTo(local.key, local.clientDraftId, local.threadId);
    if (meta) {
      const replies = meta.replyToMessageId ? meta.threadId : undefined;
      const key = replies ?? letterKey(meta.clientDraftId);
      if (!(await here(key))) {
        const found = await findMessage(meta, thread?._id);
        if (!found) return void complain("draft", NOT_HERE);
        letters.take(key, await adopt(meta.clientDraftId, found.message, found.detail));
      }
      return goTo(key, meta.clientDraftId, replies);
    }
    if (!thread) return;
    if (await takeFrom(thread._id)) return;
  } catch {
    complain("draft", "The draft could not be opened. Check your connection and try again.");
  } finally {
    opening.delete(row._id);
  }
}

/** Opens the draft a conversation holds at the provider. */
async function takeFrom(threadId: string): Promise<boolean> {
  const detail = await convex?.query(api.mail.getThread, { threadId: threadId as Id<"threads"> });
  const message = detail?.messages.findLast((x) => x.isDraft);
  if (!detail || !message) {
    complain("draft", "This draft is gone. It may have been sent or deleted.");
    return false;
  }
  if (detail.messages.some((x) => !x.isDraft)) {
    await adoptReply(detail);
    goTo(threadId, "", threadId);
    return true;
  }
  const clientDraftId = newClientId();
  letters.take(letterKey(clientDraftId), await adopt(clientDraftId, message, detail));
  goTo(letterKey(clientDraftId), clientDraftId);
  return true;
}

/** The letters of this device as rows for the list. */
export function localDrafts(
  at: ReadonlyMap<string, { compose: ComposeState; at?: number }> = kept.get(),
): LocalDraft[] {
  return [...at]
    .filter(([key]) => !replies.get(key).sent)
    .map(([key, saved]) => {
      const now = letters.get(key)?.compose ?? saved.compose;
      const text = letters.get(key) ? replies.get(key).text : saved.compose.text;
      return {
        key,
        clientDraftId: now.clientDraftId,
        ...(now.threadId && key === now.threadId && { threadId: now.threadId }),
        accountId: now.accountId,
        subject: now.subject,
        to: [...now.to, ...now.cc],
        text,
        at: saved.at ?? 0,
      };
    });
}

// ───────────── deleting ─────────────

/** Hidden from the list while they can still be taken back. */
export const leaving = createStore<ReadonlySet<string>>(new Set());

const hide = (ids: readonly string[], on: boolean) =>
  leaving.set((s) => {
    const next = new Set(s);
    for (const id of ids)
      if (on) next.add(id);
      else next.delete(id);
    return next;
  });

/**
 * A draft cannot be brought back once the provider deleted it, so it is only deleted when Undo is over. `trash` is
 * for drafts of the provider's own, which move to the trash like any mail.
 */
export function deleteDraft(
  what: DraftRow | readonly DraftRow[],
  trash: (threadId: string, accountId: string) => void,
): void {
  const rows = "_id" in what ? [what] : what;
  const ids = rows.map((r) => r._id);
  hide(ids, true);
  const timer = setTimeout(() => {
    for (const row of rows) remove(row, trash);
  }, UNDO_MS + 200);
  say(rows.length === 1 ? "Draft deleted" : `${rows.length} drafts deleted`, () => {
    clearTimeout(timer);
    hide(ids, false);
  });
}

function remove(
  { _id, local, meta, thread }: DraftRow,
  trash: (threadId: string, accountId: string) => void,
) {
  // The letter tells the provider itself when it was saved from here.
  const told = local && (letters.get(local.key)?.compose.baseVersion ?? 0) > 0;
  if (local) {
    letters.discard(local.key);
    replies.discard(local.key);
  }
  if (told) return;
  if (meta)
    convex
      ?.mutation(api.drafts.discard, { clientOpId: newClientId(), clientDraftId: meta.clientDraftId })
      .catch(() => {
        hide([_id], false);
        complain("draft", "The draft could not be deleted. It is still here.");
      });
  else if (thread) trash(thread._id, thread.accountId);
}
