// Send, undo-send and send-later (ARCHITECTURE §10.2–10.3).
//
// 1. "Sending…  Undo" shows at once; the composer is already closed.
// 2. `POST /v1/send` carries the final content, so the worker saves the provider draft synchronously before
//    `worker.scheduleSend` (the text waits in the provider's Drafts folder, never in Convex).
// 3. Undo calls `sends.cancel({clientSendId})` directly on Convex: `cancelled` reopens the composer from this
//    device's copy (also when Undo beat `/v1/send`: Convex keeps a tombstone that `scheduleSend` honours);
//    `too_late` says so.
// 4. The undo deadline is independent of delivery. Only sends.status can confirm an immediate send.
import type { ToastApi } from "@akatsuki/ui";
import { errorMessage } from "@akatsuki/ui";
import type { SendAccepted } from "@akatsuki/wire";
import { isSendUnconfirmed } from "@akatsuki/wire/errors";
import type { Backend, Mutations, ThreadId, WorkerApi } from "../backend/types.ts";
import { fullDate } from "../lib/format.ts";
import { uuidv7 } from "../lib/ids.ts";
import type { KvStore } from "../lib/kv.ts";
import { FOLLOW_UP_MS, type LocalDraft, toDraftContent } from "./model.ts";
import { composer, type PendingSend } from "./store.ts";

export interface SendDeps {
  worker: Pick<WorkerApi, "send">;
  mutations: Pick<Mutations, "cancelSend" | "setReminder">;
  fetchDraft: Backend["fetchDraft"];
  sendOutcome: Backend["sendOutcome"];
  toast: ToastApi["toast"];
  dismiss: ToastApi["dismiss"];
  local: KvStore<LocalDraft>;
  deviceId: string;
  html: (text: string) => string;
  /** Opens the composer again with this draft (after Undo or a failed send). */
  reopen: (d: LocalDraft) => void;
  timezone: string;
  now?: () => number;
  /** Follow-up lookup for new mail: tries × intervalMs until the sent message has a thread. */
  followUpPoll?: { tries: number; intervalMs: number };
}

/** Undo after scheduling a later send stays available this long. */
export const LATER_UNDO_MS = 10_000;
const UNCONFIRMED = "Delivery is unconfirmed. Check Sent before sending again.";

interface InFlight {
  request: Promise<SendAccepted | null>;
  undo?: Promise<boolean>;
}
const inflight = new Map<string, InFlight>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Starts a send. Returns the pending send (also kept in the composer store while it can be undone). */
export function sendDraft(
  draft: LocalDraft,
  opts: { undoSeconds: number; sendAt?: number },
  deps: SendDeps,
): PendingSend {
  const now = deps.now?.() ?? Date.now();
  const content = toDraftContent(draft, deps.html);
  if (!content) throw new Error("draft has no account");
  const clientSendId = uuidv7(now);
  const later = opts.sendAt !== undefined;
  const undoSeconds = Math.max(0, opts.undoSeconds);
  const sendAt = later ? opts.sendAt! : now + undoSeconds * 1000;
  const undoUntil = later ? now + LATER_UNDO_MS : sendAt;
  const pending: PendingSend = { clientSendId, draft, kind: later ? "later" : "undo", sendAt, undoUntil };
  const canUndo = undoUntil > now;
  composer.addSend(pending);
  const toastId = `send:${clientSendId}`;
  const show = (title: string) => {
    const remaining = undoUntil - (deps.now?.() ?? Date.now());
    deps.toast({
      id: toastId,
      title,
      ...(canUndo &&
        remaining > 0 && {
          action: { label: "Undo", shortcut: "undo", onAction: () => void undoSend(clientSendId, deps) },
        }),
      durationMs: remaining > 0 ? remaining : 3000,
    });
  };
  show(later ? "Scheduling…" : "Sending…");

  const failed = (title: string) =>
    deps.toast({
      id: toastId,
      tone: "error",
      title,
      description: "Your message is still a draft on this device.",
      action: { label: "Open draft", onAction: () => deps.reopen(draft) },
      durationMs: null,
    });
  const request = deps.worker
    .send({
      clientSendId,
      clientDraftId: draft.clientDraftId,
      baseVersion: draft.version,
      draft: content,
      ...(later && { sendAt }),
      undoSeconds,
      deviceId: deps.deviceId,
    })
    .catch(async (e: unknown) => {
      const active = inflight.get(clientSendId);
      if (active && !(await active.undo))
        failed(isSendUnconfirmed(e) ? UNCONFIRMED : `Couldn't send: ${errorMessage(e)}`);
      return null;
    });
  const active: InFlight = { request };
  inflight.set(clientSendId, active);

  void request.then(async (accepted) => {
    try {
      if (!accepted || inflight.get(clientSendId) !== active) return;
      if (accepted.state === "cancelled") {
        if (!active.undo) deps.toast({ id: toastId, title: "Sending cancelled." });
        return;
      }
      const scheduled = later && accepted.state === "scheduled";
      if (scheduled && !active.undo) {
        show(`Scheduled for ${fullDate(accepted.sendAt, deps.timezone)}.`);
        composer.confirmSend(pending, "scheduled");
      }
      const wait = undoUntil - (deps.now?.() ?? Date.now());
      if (wait > 0) await sleep(wait);
      if (inflight.get(clientSendId) !== active || (await active.undo)) return;
      if (!scheduled) {
        const result = await deps.sendOutcome(clientSendId).catch(() => "pending" as const);
        if (inflight.get(clientSendId) !== active) return;
        if (result === "failed") {
          failed("The message could not be sent.");
          return;
        }
        if (result !== "sent") {
          deps.toast({
            id: toastId,
            title: result === "cancelled" ? "Sending cancelled." : UNCONFIRMED,
            ...(result !== "cancelled" && { tone: "error" as const, durationMs: null }),
          });
          return;
        }
        composer.confirmSend(pending, "sent");
        deps.toast({ id: toastId, title: "Sent.", durationMs: 2500 });
      }
      // A later send has a durable provider draft and is managed from Scheduled messages.
      await deps.local.delete(draft.clientDraftId).catch(() => undefined);
      if (draft.followUp) await followUp(draft, accepted.sendAt + FOLLOW_UP_MS[draft.followUp], deps);
    } finally {
      inflight.delete(clientSendId);
      composer.removeSend(clientSendId);
    }
  });
  return pending;
}

/** Undo for a pending send. Returns true when the message was stopped. */
export async function undoSend(clientSendId: string, deps: SendDeps): Promise<boolean> {
  const p = composer.get().sends.find((s) => s.clientSendId === clientSendId);
  if (!p) return false;
  const active = inflight.get(clientSendId);
  if (!active || active.undo) return false;
  composer.removeSend(clientSendId);
  deps.dismiss(`send:${clientSendId}`);
  active.undo = deps.mutations.cancelSend({ clientSendId }).then(
    ({ result }) => {
      if (result === "too_late") deps.toast({ title: "Too late to undo. Check Sent for confirmation." });
      return result === "cancelled";
    },
    (e) => {
      deps.toast({ title: `Couldn't undo: ${errorMessage(e)}`, tone: "error" });
      return false;
    },
  );
  if (!(await active.undo)) return false;
  // The worker may still be saving the final draft; wait for /v1/send so the reopened copy has its version.
  await Promise.race([active.request, sleep(5000)]);
  inflight.delete(clientSendId);
  const meta = await deps.fetchDraft(p.draft.clientDraftId).catch(() => null);
  deps.reopen({ ...p.draft, version: meta?.version ?? p.draft.version });
  deps.toast({
    title: p.kind === "later" ? "Scheduled send cancelled." : "Sending cancelled.",
    description: "Your draft is open again.",
  });
  return true;
}

/** "Remind me if no reply": an `if_no_reply` reminder on the thread once it is known (§4.2 setReminder). */
async function followUp(draft: LocalDraft, at: number, deps: SendDeps): Promise<void> {
  let threadId = draft.threadId as ThreadId | undefined;
  const poll = deps.followUpPoll ?? { tries: 10, intervalMs: 3000 };
  for (let i = 0; !threadId && i < poll.tries; i++) {
    await sleep(poll.intervalMs);
    threadId = (await deps.fetchDraft(draft.clientDraftId).catch(() => null))?.threadId;
  }
  if (!threadId) {
    deps.toast({
      title: "Couldn't set the follow-up reminder yet.",
      description: "Open the conversation in Sent and press Shift H.",
    });
    return;
  }
  try {
    await deps.mutations.setReminder({ threadId, at, condition: "if_no_reply" });
    deps.toast({ title: `Follow-up set for ${fullDate(at, deps.timezone)} if nobody replies.` });
  } catch (e) {
    deps.toast({ title: `Couldn't set the follow-up reminder: ${errorMessage(e)}`, tone: "error" });
  }
}

/** Test seam. */
export function resetSendFlow(): void {
  inflight.clear();
}
