// The messages being written, by reply key (a thread id, or `letterKey` for a new one). The words live in the pilot's
// reply store; the desk holds the rest of the message (who it goes to, subject, files, when) and keeps both saved
// with the same DraftSaver as every other interface. It outlives the open conversation: folding one keeps its reply.
//
// What Akatsuki wrote and nobody touched is not a draft, so it is never saved into the mailbox.

import { markdownToHtml } from "@akatsuki/mail-model";
import { type Author, createReplyStore, createStore, type ReplyState } from "@akatsuki/pilot";
import { errorMessage } from "@akatsuki/ui";
import type { WorkerApi } from "../../backend/types.ts";
import { attachmentBytes, type LocalDraft, MAX_ATTACHMENT_BYTES } from "../../compose/model.ts";
import { DraftSaver, type SaveStatus } from "../../compose/saver.ts";
import { deviceId, uuidv7 } from "../../lib/ids.ts";
import { defaultStore, type KvStore } from "../../lib/kv.ts";

export const replies = createReplyStore();

export interface DeskItem {
  draft: LocalDraft;
  status: SaveStatus;
  /** "Send it tomorrow morning": the time Send will use. */
  sendAt: number | null;
}

type Kept = LocalDraft & { author?: Author };

let local: KvStore<LocalDraft> | null = null;
export const localDrafts = (): KvStore<LocalDraft> => {
  local ??= defaultStore<LocalDraft>("drafts");
  return local;
};
/** Test seam. */
export const setLocalDrafts = (s: KvStore<LocalDraft> | null): void => {
  local = s;
};

export const desk = createStore<ReadonlyMap<string, DeskItem>>(new Map());

let worker: Pick<WorkerApi, "putDraft" | "upload" | "deleteDraft"> | null = null;
const savers = new Map<string, DraftSaver>();
/** The person changed something: from here on it is a draft. */
const touched = new Set<string>();

export const connectDesk = (w: NonNullable<typeof worker>): void => {
  worker = w;
};

const put = (key: string, item: DeskItem | null): void =>
  desk.set((map) => {
    const next = new Map(map);
    if (item) next.set(key, item);
    else next.delete(key);
    return next;
  });

const saverFor = (key: string, draft: LocalDraft): DraftSaver =>
  new DraftSaver(draft, {
    worker: { putDraft: (id, body) => worker!.putDraft(id, body) },
    // The author travels with the device copy: "Written by you" is still true after a reload.
    local: {
      ...localDrafts(),
      put: (id, d) => localDrafts().put(id, { ...d, author: replies.get(key).author } as Kept),
    } as KvStore<LocalDraft>,
    deviceId: deviceId(),
    html: markdownToHtml,
    onChange: ({ status, draft: d }) => {
      const item = desk.get().get(key);
      if (!item || item.draft.clientDraftId !== d.clientDraftId) return;
      put(key, { ...item, status, draft: { ...item.draft, version: d.version, savedAt: d.savedAt } });
    },
  });

/** Lays a message on the desk unless one is there. */
export function openDraft(key: string, make: () => LocalDraft): void {
  if (desk.get().has(key)) return;
  const draft = make();
  savers.set(key, saverFor(key, draft));
  put(key, { draft, status: draft.version > 0 ? "saved" : "idle", sendAt: null });
}

/** Changes a message. `quiet` is for what the person did not do (the quote arriving). */
export function editDraft(
  key: string,
  patch: Partial<LocalDraft> | ((d: LocalDraft) => Partial<LocalDraft>),
  quiet = false,
): void {
  const item = desk.get().get(key);
  const saver = savers.get(key);
  if (!item || !saver) return;
  if (!quiet) touched.add(key);
  const draft: LocalDraft = {
    ...item.draft,
    ...(typeof patch === "function" ? patch(item.draft) : patch),
    version: saver.current().version,
  };
  put(key, { ...item, draft });
  if (touched.has(key)) saver.update(draft);
  else saver.sync(draft);
}

export const setSendAt = (key: string, sendAt: number | null): void => {
  const item = desk.get().get(key);
  if (item) put(key, { ...item, sendAt });
};

/** The words are the person's, or were asked for by them. */
const isTheirs = (r: ReplyState): boolean =>
  r.author === "you" ? r.text.trim() !== "" : r.edited || (r.chosen === null && r.text !== "");

// The words follow the reply store. Half a sentence of a running revision is not saved.
replies.subscribe(() => {
  for (const [key, item] of desk.get()) {
    const r = replies.get(key);
    if (r.sent || r.status === "writing" || r.text === item.draft.body) continue;
    editDraft(key, { body: r.text }, !touched.has(key) && !isTheirs(r));
  }
});

export const flushDraft = (key: string): Promise<unknown> =>
  touched.has(key) ? (savers.get(key)?.flush() ?? Promise.resolve()) : Promise.resolve();

export const isDraft = (key: string): boolean => touched.has(key);

/** Takes a message off the desk to send it: the version of the last save, and no more saving. */
export async function takeDraft(key: string): Promise<LocalDraft | null> {
  const item = desk.get().get(key);
  const saver = savers.get(key);
  if (!item || !saver) return null;
  const body = replies.get(key).text;
  put(key, null);
  savers.delete(key);
  touched.delete(key);
  const { version } = await saver.settle();
  saver.dispose();
  const draft = { ...item.draft, body, version };
  await localDrafts()
    .put(draft.clientDraftId, draft)
    .catch(() => undefined);
  return draft;
}

/** Brings a message back (undo send, a failed send, a draft from an earlier visit). */
export function putBack(key: string, draft: LocalDraft): void {
  savers.get(key)?.dispose();
  savers.set(key, saverFor(key, draft));
  touched.add(key);
  put(key, { draft, status: draft.version > 0 ? "saved" : "idle", sendAt: null });
}

/**
 * Throws a message away, here and in the mailbox. Returns what is needed to bring it back. `keepWords`: only what
 * was laid out and saved goes; what Akatsuki had written before still stands.
 */
export function discardDraft(
  key: string,
  discard: (clientDraftId: string) => Promise<unknown>,
  keepWords = false,
): LocalDraft | null {
  const item = desk.get().get(key);
  if (!item) return null;
  const body = replies.get(key).text;
  const saver = savers.get(key);
  put(key, null);
  savers.delete(key);
  touched.delete(key);
  if (!keepWords) replies.discard(key);
  void (async () => {
    const { version } = (await saver?.settle()) ?? item.draft;
    saver?.dispose();
    await localDrafts()
      .delete(item.draft.clientDraftId)
      .catch(() => undefined);
    if (version > 0) await discard(item.draft.clientDraftId).catch(() => undefined);
  })();
  return { ...item.draft, body };
}

/** Replies left unfinished on this device, by thread. */
export async function restoreDrafts(): Promise<void> {
  const kept = await localDrafts()
    .entries()
    .catch(() => []);
  for (const [, d] of kept as [string, Kept][]) {
    if (!d.threadId || d.mode === "new" || !d.body.trim() || desk.get().has(d.threadId)) continue;
    putBack(d.threadId, d);
    replies.load(d.threadId, { text: d.body, author: d.author ?? "you" });
  }
}

/** Uploads files into a message. Each shows at once, and says so when it could not be added. */
export function attachFiles(key: string, files: Iterable<File>): string | null {
  const item = desk.get().get(key);
  if (!item || !worker) return null;
  let total = attachmentBytes(item.draft);
  for (const file of files) {
    total += file.size;
    if (total > MAX_ATTACHMENT_BYTES) return "Files are limited to 25 MB per message.";
    const id = uuidv7();
    const patch = (p: Partial<LocalDraft["attachments"][number]>) =>
      editDraft(key, (d) => ({ attachments: d.attachments.map((a) => (a.key === id ? { ...a, ...p } : a)) }));
    editDraft(key, (d) => ({
      attachments: [
        ...d.attachments,
        {
          key: id,
          filename: file.name || "Pasted image",
          size: file.size,
          mimeType: file.type || "application/octet-stream",
          status: "uploading",
        },
      ],
    }));
    worker.upload(file, file.name || "image").then(
      (r) => patch({ status: "ready", uploadId: r.uploadId }),
      (e) => patch({ status: "error", error: errorMessage(e) }),
    );
  }
  return null;
}

/** Sign-out and tests. */
export function clearDesk(): void {
  for (const s of savers.values()) s.dispose();
  savers.clear();
  touched.clear();
  desk.set(new Map());
  replies.clear();
}
