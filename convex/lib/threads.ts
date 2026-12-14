// recomputeThread (ARCHITECTURE §3.3): the ONLY writer of threads.labelKeys, split, pendingOpCount,
// deletedPending, threadLabels and threadSearch.inInbox/isUnread/isStarred.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  type ApplyContext,
  applyContextFor,
  applyOps,
  domainOf,
  matchRule,
  SYS,
  SYS_ROLES,
  type ThreadActionLike,
} from "./model";

export const isSysRole = (role: string | undefined): boolean =>
  role !== undefined && (SYS_ROLES as readonly string[]).includes(role);

/** The label key a label row is addressed by (§3.2): `sys:<role>` for the 9 system roles, else `l:<id>`. */
export function labelKeyOf(label: Pick<Doc<"labels">, "_id" | "role">): string {
  return isSysRole(label.role) ? `sys:${label.role}` : `l:${label._id}`;
}

import { bumpRev } from "./revs";

export type ReadCtx = Pick<QueryCtx, "db">;

/** Non-terminal ops of a thread (queued, then inflight), in creation order. */
export async function pendingOpsForThread(ctx: ReadCtx, threadId: Id<"threads">): Promise<Doc<"ops">[]> {
  const [queued, inflight] = await Promise.all([
    ctx.db
      .query("ops")
      .withIndex("by_thread_state", (q) => q.eq("threadId", threadId).eq("state", "queued"))
      .collect(),
    ctx.db
      .query("ops")
      .withIndex("by_thread_state", (q) => q.eq("threadId", threadId).eq("state", "inflight"))
      .collect(),
  ]);
  // Only thread ops change what a thread shows (and count as pending on it, §3.2).
  return [...queued, ...inflight]
    .filter((o) => o.payload.kind === "thread")
    .sort((a, b) => a._creationTime - b._creationTime);
}

export async function applyContextForAccount(
  ctx: ReadCtx,
  account: Doc<"mailAccounts">,
): Promise<ApplyContext> {
  if (account.provider === "gmail") return applyContextFor("gmail", []);
  const labels = await ctx.db
    .query("labels")
    .withIndex("by_account", (q) => q.eq("accountId", account._id))
    .collect();
  return applyContextFor(
    account.provider,
    labels.filter((l) => l.exclusive && !isSysRole(l.role)).map((l) => l._id),
  );
}

export async function loadVipSet(ctx: ReadCtx, userId: string): Promise<Set<string>> {
  const rows = await ctx.db
    .query("senderPrefs")
    .withIndex("by_user_vip", (q) => q.eq("userId", userId).eq("vip", true))
    .collect();
  return new Set(rows.map((r) => r.sender));
}

export function isVipInSet(email: string | undefined, vips: ReadonlySet<string>): boolean {
  if (!email || vips.size === 0) return false;
  const e = email.toLowerCase();
  return vips.has(e) || vips.has(`@${domainOf(e)}`);
}

export async function isVipSender(
  ctx: ReadCtx,
  userId: string,
  email: string | undefined,
  vipCache?: Map<string, boolean>,
): Promise<boolean> {
  if (!email) return false;
  const e = email.toLowerCase();
  const cached = vipCache?.get(e);
  if (cached !== undefined) return cached;
  const domain = `@${domainOf(e)}`;
  const [exact, dom] = await Promise.all([
    ctx.db
      .query("senderPrefs")
      .withIndex("by_user_sender", (q) => q.eq("userId", userId).eq("sender", e))
      .unique(),
    ctx.db
      .query("senderPrefs")
      .withIndex("by_user_sender", (q) => q.eq("userId", userId).eq("sender", domain))
      .unique(),
  ]);
  const vip = Boolean(exact?.vip || dom?.vip);
  vipCache?.set(e, vip);
  return vip;
}

export interface RecomputeBatchCtx {
  account?: Doc<"mailAccounts">;
  applyCtx?: ApplyContext;
  /** Preloaded splits for the user (ordered by `order`). */
  splits?: Doc<"splits">[];
  /** Preloaded VIP sender entries (lowercased emails and `@domain`). */
  vipSet?: ReadonlySet<string>;
  /** Memoized `isVipSender` results keyed by lowercased email. */
  vipCache?: Map<string, boolean>;
  /** Optional shared rev for single-account batch mutations. */
  batchRev?: number;
  /** Per-account caches when a batch spans multiple accounts. */
  accountsById?: Map<string, Doc<"mailAccounts">>;
  applyCtxByAccount?: Map<string, ApplyContext>;
  batchRevByAccount?: Map<string, number>;
}

export interface RecomputeOpts {
  batch?: RecomputeBatchCtx;
  /** Preloaded thread doc (skips `ctx.db.get(threadId)`). */
  thread?: Doc<"threads">;
  /** Known pending thread ops (skips `pendingOpsForThread`). */
  pendingOps?: Doc<"ops">[];
  /** True when the thread was just inserted in this mutation (no existing `threadLabels`). */
  isNew?: boolean;
  /** Preloaded `threadSearch` row (or null if known absent). */
  search?: Doc<"threadSearch"> | null;
  /** Skip rev bump & thread patch when no derived fields or `threadLabels` changed. */
  skipIfUnchanged?: boolean;
}

const sameStrings = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** First split (by order) whose rule matches, else "split:other". Inbox threads only. */
export async function evaluateSplit(
  ctx: ReadCtx,
  thread: Doc<"threads">,
  labelKeys: string[],
  batch?: Pick<RecomputeBatchCtx, "splits" | "vipSet" | "vipCache">,
): Promise<string> {
  const splits =
    batch?.splits ??
    (await ctx.db
      .query("splits")
      .withIndex("by_user_order", (q) => q.eq("userId", thread.userId))
      .take(50));
  if (splits.length === 0) return "split:other";
  const fromEmail = thread.lastFrom?.email;
  const vip = batch?.vipSet
    ? isVipInSet(fromEmail, batch.vipSet)
    : await isVipSender(ctx, thread.userId, fromEmail, batch?.vipCache);
  const facts = {
    fromEmail,
    participants: thread.participants.map((p) => p.email),
    labelKeys,
    triage: thread.triage
      ? { category: thread.triage.category, needsReply: thread.triage.needsReply }
      : undefined,
    isBulk: thread.isBulk,
    listId: thread.listId,
    subject: thread.subject,
    accountId: thread.accountId,
    vip,
  };
  for (const s of splits) if (matchRule(s.rule, facts)) return `split:${s._id}`;
  return "split:other";
}

export interface RecomputeResult {
  labelKeys: string[];
  split?: string;
  deletedPending: boolean;
  rev: number;
}

export async function recomputeThread(
  ctx: MutationCtx,
  threadId: Id<"threads">,
  opts?: RecomputeOpts,
): Promise<RecomputeResult | null> {
  const thread = opts?.thread ?? (await ctx.db.get(threadId));
  if (!thread) return null;

  const batch = opts?.batch;
  let account =
    batch?.account?._id === thread.accountId ? batch.account : batch?.accountsById?.get(thread.accountId);
  if (!account) {
    const loaded = await ctx.db.get(thread.accountId);
    if (!loaded) return null;
    account = loaded;
    batch?.accountsById?.set(thread.accountId, account);
  }

  const cachedApplyCtx =
    batch?.account?._id === thread.accountId && batch.applyCtx
      ? batch.applyCtx
      : batch?.applyCtxByAccount?.get(thread.accountId);

  const [ops, applyCtx] = await Promise.all([
    opts?.pendingOps !== undefined
      ? Promise.resolve(opts.pendingOps)
      : opts?.isNew
        ? Promise.resolve([] as Doc<"ops">[])
        : pendingOpsForThread(ctx, threadId),
    cachedApplyCtx
      ? Promise.resolve(cachedApplyCtx)
      : applyContextForAccount(ctx, account).then((ac) => {
          batch?.applyCtxByAccount?.set(thread.accountId, ac);
          return ac;
        }),
  ]);

  const actions = ops.flatMap((o) =>
    o.payload.kind === "thread" ? [o.payload.action as ThreadActionLike] : [],
  );
  const visible = applyOps(thread.syncedLabelKeys, actions, applyCtx);
  const labelKeys = visible.deleted ? [] : visible.keys;
  const inInbox = labelKeys.includes(SYS.inbox);
  const isUnread = labelKeys.includes(SYS.unread);
  const split = inInbox ? await evaluateSplit(ctx, thread, labelKeys, batch) : undefined;

  // threadLabels: one row per visible key plus one split row for inbox threads.
  const desired = new Map<string, { sortAt: number; isUnread: boolean }>();
  for (const key of labelKeys) {
    const sortAt =
      key === SYS.snoozed && thread.snoozedUntil !== undefined ? thread.snoozedUntil : thread.sortAt;
    desired.set(key, { sortAt, isUnread });
  }
  if (split) desired.set(split, { sortAt: thread.sortAt, isUnread });

  const [existing, search] = await Promise.all([
    opts?.isNew
      ? Promise.resolve([] as Doc<"threadLabels">[])
      : ctx.db
          .query("threadLabels")
          .withIndex("by_thread", (q) => q.eq("threadId", threadId))
          .collect(),
    opts?.search !== undefined
      ? Promise.resolve(opts.search)
      : ctx.db
          .query("threadSearch")
          .withIndex("by_thread", (q) => q.eq("threadId", threadId))
          .unique(),
  ]);

  const writes: Promise<unknown>[] = [];
  let labelsChanged = false;
  for (const row of existing) {
    const want = desired.get(row.labelKey);
    if (!want) {
      labelsChanged = true;
      writes.push(ctx.db.delete(row._id));
    } else {
      if (want.sortAt !== row.sortAt || want.isUnread !== row.isUnread) {
        labelsChanged = true;
        writes.push(ctx.db.patch(row._id, want));
      }
      desired.delete(row.labelKey);
    }
  }
  for (const [labelKey, v] of desired) {
    labelsChanged = true;
    writes.push(
      ctx.db.insert("threadLabels", {
        userId: thread.userId,
        accountId: thread.accountId,
        threadId,
        labelKey,
        sortAt: v.sortAt,
        isUnread: v.isUnread,
      }),
    );
  }

  const isStarred = labelKeys.includes(SYS.starred);
  let searchChanged = false;
  if (
    search &&
    (search.inInbox !== inInbox || search.isUnread !== isUnread || search.isStarred !== isStarred)
  ) {
    searchChanged = true;
    writes.push(ctx.db.patch(search._id, { inInbox, isUnread, isStarred }));
  }

  if (
    opts?.skipIfUnchanged &&
    !labelsChanged &&
    !searchChanged &&
    sameStrings(thread.labelKeys, labelKeys) &&
    thread.split === split &&
    thread.pendingOpCount === ops.length &&
    thread.deletedPending === visible.deleted
  ) {
    return { labelKeys, split, deletedPending: visible.deleted, rev: thread.rev };
  }

  let rev: number;
  if (batch?.batchRev !== undefined && batch.account?._id === thread.accountId) {
    rev = batch.batchRev;
  } else if (batch?.batchRevByAccount) {
    let r = batch.batchRevByAccount.get(thread.accountId);
    if (r === undefined) {
      r = await bumpRev(ctx, thread.accountId);
      batch.batchRevByAccount.set(thread.accountId, r);
    }
    rev = r;
  } else {
    rev = await bumpRev(ctx, thread.accountId);
  }

  writes.push(
    ctx.db.patch(threadId, {
      labelKeys,
      split,
      pendingOpCount: ops.length,
      deletedPending: visible.deleted,
      rev,
      updatedAt: Date.now(),
    }),
  );
  await Promise.all(writes);
  return { labelKeys, split, deletedPending: visible.deleted, rev };
}

/** Visible keys a thread would have after one more action (used for ops.effect). */
export async function previewAction(
  ctx: ReadCtx,
  thread: Doc<"threads">,
  account: Doc<"mailAccounts">,
  action: ThreadActionLike,
  opts?: { applyCtx?: ApplyContext; pendingOps?: Doc<"ops">[] },
): Promise<{ before: string[]; after: string[] }> {
  const [ops, actx] = await Promise.all([
    opts?.pendingOps !== undefined ? Promise.resolve(opts.pendingOps) : pendingOpsForThread(ctx, thread._id),
    opts?.applyCtx ? Promise.resolve(opts.applyCtx) : applyContextForAccount(ctx, account),
  ]);
  const actions = ops.flatMap((o) =>
    o.payload.kind === "thread" ? [o.payload.action as ThreadActionLike] : [],
  );
  const before = applyOps(thread.syncedLabelKeys, actions, actx).keys;
  const after = applyOps(thread.syncedLabelKeys, [...actions, action], actx).keys;
  return { before, after };
}
