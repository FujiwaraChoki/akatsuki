// Entitlement storage and lapse handling (ARCHITECTURE §13.3).
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { computeEntitlement } from "../ee/entitlement";
import { appError, appErrorValue } from "./errors";
import { recomputeThread } from "./threads";

const DAY = 24 * 60 * 60 * 1000;
export const PURGE_AFTER_MS = 30 * DAY;
export const PURGE_WARNING_AFTER_MS = 23 * DAY;

export const BILLING_CHANGE_MS = 5 * 60_000;

/** Unlink atomically with login deletion. A cached webhook status alone cannot prove all plans ended. */
export async function removeBillingForDeletion(ctx: MutationCtx, userId: string) {
  const row = await ctx.db
    .query("billing")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (!row) return;
  const now = Date.now();
  if (
    (row.changeLease && row.changeLease.expiresAt > now) ||
    !["none", "canceled", "incomplete_expired"].includes(row.status) ||
    ((row.stripeCustomerId || row.stripeSubscriptionId) &&
      (row.cancellationConfirmedAt === undefined || now - row.cancellationConfirmedAt >= BILLING_CHANGE_MS))
  ) {
    throw appError("invalid_action", "Confirm cancellation before deleting this account.");
  }
  // A new checkout must no longer be able to start while the background purge is running.
  await ctx.db.delete(row._id);
}

/** Fails queued ops of a user that lost hostedSync (§13.3 "Queued ops fail with not_entitled"). */
async function failQueuedOps(ctx: MutationCtx, userId: string, now: number) {
  const accounts = await ctx.db
    .query("mailAccounts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const a of accounts) {
    const ops = await ctx.db
      .query("ops")
      .withIndex("by_account_state", (q) => q.eq("accountId", a._id).eq("state", "queued"))
      .take(500);
    const touched = new Set<string>();
    for (const op of ops) {
      await ctx.db.patch(op._id, {
        state: "failed",
        completedAt: now,
        lastError: appErrorValue("not_entitled"),
      });
      if (op.threadId) touched.add(op.threadId);
    }
    for (const t of touched) await recomputeThread(ctx, t as Doc<"threads">["_id"]);
  }
}

/** Recomputes and stores the entitlement, schedules the next re-evaluation and handles lapse/return. */
export async function storeEntitlement(
  ctx: MutationCtx,
  billing: Doc<"billing">,
  now = Date.now(),
): Promise<void> {
  const entitlement = computeEntitlement(billing, now);
  const patch: Partial<Doc<"billing">> = { entitlement, updatedAt: now };

  if (billing.reevaluateFnId) await ctx.scheduler.cancel(billing.reevaluateFnId);
  patch.reevaluateFnId =
    entitlement.until > now && entitlement.until < Number.MAX_SAFE_INTEGER
      ? await ctx.scheduler.runAt(entitlement.until, internal.billing.reevaluate, { userId: billing.userId })
      : undefined;

  if (entitlement.state === "lapsed" && billing.lapsedAt === undefined) {
    patch.lapsedAt = now;
    patch.purgeFnId = await ctx.scheduler.runAt(now + PURGE_AFTER_MS, internal.billing.purgeLapsed, {
      userId: billing.userId,
    });
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_user", (q) => q.eq("userId", billing.userId))
      .unique();
    if (profile?.email) {
      await ctx.scheduler.runAt(now + PURGE_WARNING_AFTER_MS, internal.billing.purgeWarning, {
        userId: billing.userId,
      });
    }
    await failQueuedOps(ctx, billing.userId, now);
  } else if (entitlement.hostedSync && billing.lapsedAt !== undefined) {
    if (billing.purgeFnId) await ctx.scheduler.cancel(billing.purgeFnId);
    patch.lapsedAt = undefined;
    patch.purgeFnId = undefined;
  }
  await ctx.db.patch(billing._id, patch);
}
