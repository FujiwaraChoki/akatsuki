// Send with undo (ARCHITECTURE §10.2, §10.3). The composer closes at once and a toast shows "Sending… Undo".
// `POST /v1/send` saves the final draft at the provider and schedules the send in Convex; Undo calls
// `sends.cancel` directly on Convex (which leaves a tombstone if the worker has not scheduled yet) and reopens the
// composer from the local copy. Send later uses the same path with `sendAt`.

import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { type SendOutcome, waitForSendOutcome } from "@akatsuki/mail-model";
import type { DraftContent } from "@akatsuki/wire";
import { isSendUnconfirmed } from "@akatsuki/wire/errors";
import { router } from "expo-router";
import { convex, requireWorker } from "../lib/clients";
import { kvDelete, kvSet } from "../lib/db";
import { errorText } from "../lib/errors";
import * as haptics from "../lib/haptics";
import { newClientId } from "../lib/ids";
import {
  type ComposeState,
  canUndo,
  draftContent,
  type SendEvent,
  type SendPhase,
  sendReducer,
  sendStatus,
} from "../vm/compose";
import { describeTime } from "../vm/snooze";
import { dismissToast, showToast } from "./toasts";

export const composeKey = (clientDraftId: string) => `compose:${clientDraftId}`;

/** `DraftContent` for the worker (ids in the compose state are plain strings from Convex rows). */
export function toDraftContent(state: ComposeState): DraftContent {
  const { inReplyToMessageId, forwardOfMessageId, ...d } = draftContent(state);
  return {
    ...d,
    attachments: d.attachments as DraftContent["attachments"],
    accountId: d.accountId as Id<"mailAccounts">,
    ...(inReplyToMessageId ? { inReplyToMessageId: inReplyToMessageId as Id<"messages"> } : {}),
    ...(forwardOfMessageId ? { forwardOfMessageId: forwardOfMessageId as Id<"messages"> } : {}),
  };
}

/** Keeps the local copy the composer reopens from (§10.3: "the composer reopens from the device's local copy"). */
export async function saveLocalCompose(state: ComposeState): Promise<void> {
  await kvSet(composeKey(state.clientDraftId), state);
}

export function reopenCompose(clientDraftId: string): void {
  router.push({ pathname: "/compose", params: { restore: clientDraftId } });
}

export type SendResult = Exclude<SendOutcome, "pending">;

export interface SendOptions {
  deviceId: string;
  undoSeconds: number;
  timeZone: string;
  /** Send later. */
  sendAt?: number;
  /** Immediate sends report the final result, never the worker's acceptance or a local countdown. */
  onOutcome?: (result: SendResult) => void;
  /** Every change of the send, for screens that show it themselves. */
  onPhase?: (phase: SendPhase) => void;
  /** No toasts while it goes well: the screen shows the send and its Undo. Failures are still shown. */
  quiet?: boolean;
  /** Where Undo and "Open draft" bring the message back. Default: the composer route. */
  onReopen?: (clientDraftId: string) => void;
  /** The draft's version at the provider when it is not yet known: a save under way, or a send taken back. */
  baseVersion?: () => Promise<number>;
}

/** What a screen can do with a send that is under way. */
export interface SendHandle {
  clientSendId: string;
  undo: () => void;
}

export function startSend(state: ComposeState, opts: SendOptions): SendHandle {
  const clientSendId = newClientId();
  const toastId = `send:${clientSendId}`;
  const later = opts.sendAt !== undefined;
  let phase: SendPhase = { kind: "idle" };
  let ticker: ReturnType<typeof setInterval> | null = null;
  let cancelling: Promise<void> | undefined;
  const describe = (at: number) => describeTime(at, Date.now(), opts.timeZone);
  const reopen = opts.onReopen ?? reopenCompose;

  const render = () => {
    const now = Date.now();
    const text = sendStatus(phase, now, describe);
    const undoable = canUndo(phase, now);
    const terminal =
      phase.kind === "sent" ||
      phase.kind === "unknown" ||
      phase.kind === "cancelled" ||
      phase.kind === "too_late" ||
      phase.kind === "failed";
    const trouble = phase.kind === "failed" || phase.kind === "unknown" || phase.kind === "too_late";
    if (opts.quiet && !trouble) dismissToast(toastId);
    else
      showToast({
        id: toastId,
        text,
        tone: phase.kind === "failed" || phase.kind === "unknown" ? "error" : "default",
        durationMs: terminal
          ? phase.kind === "failed" || phase.kind === "unknown"
            ? 0
            : 3000
          : phase.kind === "scheduled" && phase.later
            ? 10_000
            : 0,
        actions: undoable
          ? [{ label: "Undo", run: undo }]
          : phase.kind === "failed" || phase.kind === "unknown"
            ? [
                {
                  label: "Open draft",
                  run: () => {
                    dismissToast(toastId);
                    reopen(state.clientDraftId);
                  },
                },
              ]
            : [],
      });
    if (phase.kind !== "scheduled" && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  };

  const dispatch = (e: SendEvent) => {
    // Undo and the live status query can both report cancellation, in either order.
    if (
      phase.kind === "cancelled" ||
      phase.kind === "failed" ||
      phase.kind === "sent" ||
      phase.kind === "unknown"
    )
      return;
    phase = sendReducer(phase, e);
    render();
    opts.onPhase?.(phase);
    const result = phase.kind;
    if (result !== "sent" && result !== "failed" && result !== "cancelled" && result !== "unknown") return;
    opts.onOutcome?.(result);
    if (result === "sent") {
      haptics.success();
      void kvDelete(composeKey(state.clientDraftId)).catch(() => {});
    } else if (result === "cancelled") reopen(state.clientDraftId);
    else haptics.warning();
  };

  function undo() {
    if (!canUndo(phase, Date.now())) return;
    dispatch({ type: "undo" });
    haptics.tick();
    if (!convex) return dispatch({ type: "outcome", result: "unknown" });
    cancelling = convex
      .mutation(api.sends.cancel, { clientSendId })
      .then(({ result }) => {
        dispatch({ type: "cancel_result", result });
      })
      .catch(() => {
        // The cancellation request failed. Immediate sends still have a status query to settle them.
        if (phase.kind === "cancelling" && later) dispatch({ type: "outcome", result: "unknown" });
      });
  }

  dispatch({ type: "submit", clientSendId, later });
  const draft = toDraftContent(state);
  saveLocalCompose(state)
    .catch(() => {})
    .then(() => opts.baseVersion?.() ?? state.baseVersion)
    .then((baseVersion) =>
      requireWorker().send({
        clientSendId,
        clientDraftId: state.clientDraftId,
        baseVersion,
        draft,
        ...(later ? { sendAt: opts.sendAt } : {}),
        undoSeconds: opts.undoSeconds,
        deviceId: opts.deviceId,
      }),
    )
    .then((accepted) => {
      // Even when the Undo request is still outstanding, a worker tombstone confirms cancellation.
      if (accepted.state === "cancelled") return dispatch({ type: "outcome", result: "cancelled" });
      dispatch({ type: "accepted", sendAt: accepted.sendAt, state: accepted.state });
      if (phase.kind === "scheduled" && !later) {
        ticker = setInterval(() => {
          if (phase.kind === "scheduled" && Date.now() >= phase.sendAt) dispatch({ type: "elapsed" });
          else render();
        }, 1000);
      }
      if (phase.kind === "cancelled" || later) return;
      // A 202 and a local countdown both precede the provider call.
      const confirm = async () => {
        if (!convex) return "pending" as const;
        return waitForSendOutcome(convex.watchQuery(api.sends.status, { clientSendId }));
      };
      void confirm()
        .catch(() => "pending" as const)
        .then(async (result) => {
          if (result === "pending" || result === "unknown") await cancelling;
          dispatch({ type: "outcome", result });
        });
    })
    .catch(async (err) => {
      await cancelling;
      if (isSendUnconfirmed(err)) dispatch({ type: "outcome", result: "unknown" });
      else dispatch({ type: "error", message: `Not sent. ${errorText(err)}` });
    });

  return { clientSendId, undo };
}
