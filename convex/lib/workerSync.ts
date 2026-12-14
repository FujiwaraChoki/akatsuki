// Worker-side write paths shared by worker.upsertThreads, worker.completeOps and worker.upsertLabels
// (ARCHITECTURE §4.3, §4.4, §5.4). Bodies are never written here: headers, snippets and flags only.
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { triageRouteKind } from "../ai";
import { appError } from "./errors";
import {
  CAPS,
  isLabelKey,
  isSplitKey,
  matchRule,
  SYS,
  type ThreadActionLike,
  threadAggregates,
  threadKeysFromMessages,
  threadSearchText,
  truncate,
} from "./model";
import { enqueueThreadAction, opsForClientOp } from "./ops";
import { bumpRev, tombstone } from "./revs";
import {
  applyContextForAccount,
  isVipInSet,
  labelKeyOf,
  loadVipSet,
  type RecomputeBatchCtx,
  recomputeThread,
} from "./threads";
import { activeTimer, fireTimer } from "./timers";

export type Addr = { name?: string; email: string };

export interface MessageUpsert {
  providerMessageId: string;
  rfcMessageId?: string;
  inReplyTo?: string;
  references: string[];
  from?: Addr;
  to: Addr[];
  cc: Addr[];
  bcc: Addr[];
  replyTo: Addr[];
  subject: string;
  snippet: string;
  date: number;
  labelKeys: string[];
  isUnread: boolean;
  isDraft: boolean;
  isOutbound: boolean;
  hasAttachments: boolean;
  sizeBytes?: number;
  listId?: string;
  listUnsubscribe?: { http?: string; mailto?: string; oneClick: boolean };
  authSummary?: { spf: string; dkim: string; dmarc: string };
  imapLocations?: { remoteFolderId: string; uidValidity: number; uid: number }[];
}

export interface ThreadUpsert {
  providerThreadId: string;
  providerVersion?: bigint;
  complete: boolean;
  messages: MessageUpsert[];
  removedProviderMessageIds?: string[];
}

export type CursorUpdate =
  | { kind: "gmail"; historyId: string }
  | {
      kind: "folder";
      remoteFolderId: string;
      labelKey: string;
      uidValidity?: number;
      uidNext?: number;
      highestModSeq?: string;
      deltaLink?: string;
    }
  | { kind: "backfill"; beforeAt: number }
  | { kind: "phase"; syncPhase: "baseline" | "inbox_first" | "window" | "backfill" | "complete" };

export interface RemoteLabelIn {
  providerLabelId: string;
  name: string;
  kind: "system" | "user" | "folder" | "category" | "keyword";
  role?: Doc<"labels">["role"];
  exclusive: boolean;
  color?: string;
  hidden: boolean;
}

const normAddr = (a: Addr): Addr => {
  const email = a.email.trim().toLowerCase();
  return a.name ? { name: truncate(a.name, 200), email } : { email };
};
const normAddrs = (list: Addr[]) => list.slice(0, CAPS.addrList).map(normAddr);
const cleanKeys = (keys: string[]) =>
  [...new Set(keys.filter((k) => isLabelKey(k) && !isSplitKey(k)))].sort();

export async function requireLease(ctx: MutationCtx, accountId: Id<"mailAccounts">, workerId: string) {
  const state = await ctx.db
    .query("syncState")
    .withIndex("by_account", (q) => q.eq("accountId", accountId))
    .unique();
  if (!state || state.leaseOwner !== workerId) throw appError("lease_lost");
  const account = await ctx.db.get(accountId);
  if (!account) throw appError("not_found");
  return { state, account };
}

// ───────────── labels ─────────────

/** The folder created on folder accounts whose server has no `\\Archive` folder (D-392). */
export const ARCHIVE_FOLDER_NAME = "Archive";

export async function upsertLabelsImpl(
  ctx: MutationCtx,
  account: Doc<"mailAccounts">,
  labels: RemoteLabelIn[],
  complete: boolean,
): Promise<Record<string, string>> {
  const existing = await ctx.db
    .query("labels")
    .withIndex("by_account", (q) => q.eq("accountId", account._id))
    .collect();
  const byProvider = new Map(existing.filter((l) => l.providerLabelId).map((l) => [l.providerLabelId!, l]));
  // Rows still waiting for their label_create: a label the provider reports with the same name (or the
  // archive role, D-392) is that row, so it is adopted instead of duplicated.
  const pending = existing.filter((l) => !l.providerLabelId && !l.pendingDelete);
  const adopt = (l: RemoteLabelIn) => {
    const i = pending.findIndex(
      (p) => (l.role === "archive" && p.role === "archive") || p.name.toLowerCase() === l.name.toLowerCase(),
    );
    return i < 0 ? undefined : pending.splice(i, 1)[0];
  };
  const out: Record<string, string> = {};
  const seen = new Set<string>();
  let rev: number | undefined;
  const nextRev = async () => (rev ??= await bumpRev(ctx, account._id));
  for (const l of labels) {
    seen.add(l.providerLabelId);
    const fields = {
      name: truncate(l.name, 225),
      kind: l.kind,
      role: l.role,
      exclusive: l.exclusive,
      color: l.color,
      hidden: l.hidden,
    };
    const row = byProvider.get(l.providerLabelId);
    const adopted = row ? undefined : adopt(l);
    if (row) {
      const changed = (Object.keys(fields) as (keyof typeof fields)[]).some((k) => row[k] !== fields[k]);
      if (changed) await ctx.db.patch(row._id, { ...fields, rev: await nextRev() });
      out[l.providerLabelId] = labelKeyOf({ _id: row._id, role: l.role });
    } else if (adopted) {
      await ctx.db.patch(adopted._id, {
        providerLabelId: l.providerLabelId,
        ...fields,
        rev: await nextRev(),
      });
      byProvider.set(l.providerLabelId, { ...adopted, providerLabelId: l.providerLabelId, ...fields });
      out[l.providerLabelId] = labelKeyOf({ _id: adopted._id, role: l.role });
    } else {
      const id = await ctx.db.insert("labels", {
        userId: account.userId,
        accountId: account._id,
        providerLabelId: l.providerLabelId,
        ...fields,
        pendingDelete: false,
        rev: await nextRev(),
      });
      out[l.providerLabelId] = labelKeyOf({ _id: id, role: l.role });
    }
  }
  if (complete) {
    for (const row of existing) {
      // Labels still waiting for their label_create op have no provider id yet and stay.
      if (!row.providerLabelId || seen.has(row.providerLabelId)) continue;
      await ctx.db.delete(row._id);
      await tombstone(ctx, account._id, "labels", row._id);
    }
    // Folder accounts always have an Archive folder to archive into (§5.1): when the server has none,
    // a placeholder row stands in, and the first archive creates the folder (D-392).
    const hasArchive =
      labels.some((l) => l.role === "archive") ||
      existing.some((l) => l.role === "archive" && !l.pendingDelete);
    if (!account.caps.multiLabel && !hasArchive) {
      await ctx.db.insert("labels", {
        userId: account.userId,
        accountId: account._id,
        name: ARCHIVE_FOLDER_NAME,
        kind: "folder",
        role: "archive",
        exclusive: true,
        hidden: false,
        pendingDelete: false,
        rev: await nextRev(),
      });
    }
  }
  return out;
}

// ───────────── cursors ─────────────

export async function applyCursor(
  ctx: MutationCtx,
  state: Doc<"syncState">,
  account: Doc<"mailAccounts">,
  c: CursorUpdate,
) {
  const now = Date.now();
  switch (c.kind) {
    case "gmail":
      if (!/^\d+$/.test(c.historyId))
        throw appError("invalid_argument", "historyId must be a decimal string.");
      await ctx.db.patch(state._id, { gmailHistoryId: c.historyId, updatedAt: now });
      return;
    case "backfill":
      await ctx.db.patch(state._id, { backfillBeforeAt: c.beforeAt, updatedAt: now });
      return;
    case "phase":
      await ctx.db.patch(state._id, { syncPhase: c.syncPhase, updatedAt: now });
      return;
    case "folder": {
      const row = await ctx.db
        .query("folderCursors")
        .withIndex("by_account_folder", (q) =>
          q.eq("accountId", account._id).eq("remoteFolderId", c.remoteFolderId),
        )
        .unique();
      const fields = {
        labelKey: c.labelKey,
        uidValidity: c.uidValidity,
        uidNext: c.uidNext,
        highestModSeq: c.highestModSeq,
        deltaLink: c.deltaLink,
        lastSyncedAt: now,
      };
      if (row) await ctx.db.patch(row._id, fields);
      else
        await ctx.db.insert("folderCursors", {
          accountId: account._id,
          remoteFolderId: c.remoteFolderId,
          ...fields,
        });
      return;
    }
  }
}

// ───────────── threads ─────────────

async function deleteThreadCompletely(ctx: MutationCtx, thread: Doc<"threads">) {
  const msgs = await ctx.db
    .query("messages")
    .withIndex("by_thread_date", (q) => q.eq("threadId", thread._id))
    .collect();
  for (const m of msgs) {
    await ctx.db.delete(m._id);
    await tombstone(ctx, thread.accountId, "messages", m._id);
  }
  for (const r of await ctx.db
    .query("threadLabels")
    .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
    .collect())
    await ctx.db.delete(r._id);
  for (const r of await ctx.db
    .query("threadSearch")
    .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
    .collect())
    await ctx.db.delete(r._id);
  for (const r of await ctx.db
    .query("timers")
    .withIndex("by_thread_kind_state", (q) => q.eq("threadId", thread._id))
    .collect()) {
    if (r.state === "active" && r.scheduledFnId) await ctx.scheduler.cancel(r.scheduledFnId);
    await ctx.db.delete(r._id);
  }
  await ctx.db.delete(thread._id);
  await tombstone(ctx, thread.accountId, "threads", thread._id);
}

interface ContactBump {
  name?: string;
  lastAt: number;
  sentCount: number;
  receivedCount: number;
}

function recordContactBump(
  bumps: Map<string, ContactBump>,
  addr: Addr,
  at: number,
  dir: "sent" | "received",
) {
  const email = addr.email.trim().toLowerCase();
  if (!email.includes("@")) return;
  const cur = bumps.get(email);
  if (cur) {
    if (addr.name) cur.name = addr.name;
    if (at > cur.lastAt) cur.lastAt = at;
    if (dir === "sent") cur.sentCount++;
    else cur.receivedCount++;
  } else {
    bumps.set(email, {
      name: addr.name,
      lastAt: at,
      sentCount: dir === "sent" ? 1 : 0,
      receivedCount: dir === "received" ? 1 : 0,
    });
  }
}

async function flushContactBumps(ctx: MutationCtx, userId: string, bumps: Map<string, ContactBump>) {
  if (bumps.size === 0) return;
  const entries = [...bumps.entries()];
  const existing = await Promise.all(
    entries.map(([email]) =>
      ctx.db
        .query("contacts")
        .withIndex("by_user_email", (q) => q.eq("userId", userId).eq("email", email))
        .unique(),
    ),
  );
  await Promise.all(
    entries.map(([email, bump], i) => {
      const row = existing[i];
      const name = bump.name ?? row?.name;
      const searchText = `${name ?? ""} ${email}`.trim();
      if (row) {
        return ctx.db.patch(row._id, {
          name,
          searchText,
          lastAt: Math.max(row.lastAt, bump.lastAt),
          sentCount: row.sentCount + bump.sentCount,
          receivedCount: row.receivedCount + bump.receivedCount,
        });
      }
      return ctx.db.insert("contacts", {
        userId,
        email,
        name,
        searchText,
        lastAt: bump.lastAt,
        sentCount: bump.sentCount,
        receivedCount: bump.receivedCount,
      });
    }),
  );
}

export interface UpsertResult {
  written: number;
  skippedStale: number;
  newInbound: { threadId: Id<"threads">; isInbox: boolean }[];
}

/**
 * Whether a message dated `date` arrived after `account` was connected (D-402). Provider dates are receive
 * times (Gmail internalDate, Graph receivedDateTime, IMAP INTERNALDATE). Mail older than the connection is
 * history the user already dealt with elsewhere, whichever sync step brings it in.
 */
export function arrivedSinceConnect(account: Pick<Doc<"mailAccounts">, "createdAt">, date: number): boolean {
  return date >= account.createdAt;
}

/**
 * Folds provider message ids that are gone at the provider into the thread upserts (D-410). IMAP threads are
 * partial (`complete: false`, D-223), so an expunged or moved-away message is never dropped by omission: the
 * worker names it, and this finds its thread and adds it to that thread's `removedProviderMessageIds` (a thread
 * that is not part of the call gets an upsert with no messages, which recomputes it or deletes it when empty).
 * Ids Convex does not know, and ids the same call upserts, are ignored.
 */
async function withDeletedMessages(
  ctx: MutationCtx,
  account: Doc<"mailAccounts">,
  threads: ThreadUpsert[],
  deletedMessages: string[],
): Promise<ThreadUpsert[]> {
  if (deletedMessages.length === 0) return threads;
  const listed = new Set(threads.flatMap((t) => t.messages.map((m) => m.providerMessageId)));
  const candidates = [...new Set(deletedMessages)].filter((id) => !listed.has(id));
  if (candidates.length === 0) return threads;

  const foundMsgs = await Promise.all(
    candidates.map((providerMessageId) =>
      ctx.db
        .query("messages")
        .withIndex("by_account_provider", (q) =>
          q.eq("accountId", account._id).eq("providerMessageId", providerMessageId),
        )
        .unique(),
    ),
  );
  const existingMsgs = foundMsgs.filter((m): m is Doc<"messages"> => m !== null);
  if (existingMsgs.length === 0) return threads;

  const uniqueThreadIds = [...new Set(existingMsgs.map((m) => m.threadId))];
  const threadDocs = await Promise.all(uniqueThreadIds.map((id) => ctx.db.get(id)));
  const providerThreadOf = new Map<Id<"threads">, string | null>(
    uniqueThreadIds.map((id, i) => [id, threadDocs[i]?.providerThreadId ?? null]),
  );

  const out = threads.map((t) => ({ ...t }));
  const byProviderThread = new Map(out.map((t) => [t.providerThreadId, t]));
  for (const m of existingMsgs) {
    const providerThreadId = providerThreadOf.get(m.threadId) ?? null;
    if (providerThreadId === null) continue;
    let tu = byProviderThread.get(providerThreadId);
    if (!tu) {
      tu = { providerThreadId, complete: false, messages: [] };
      out.push(tu);
      byProviderThread.set(providerThreadId, tu);
    }
    tu.removedProviderMessageIds = [...(tu.removedProviderMessageIds ?? []), m.providerMessageId];
  }
  return out;
}

/**
 * A sent message reaches Convex: its read-receipt row (created by `worker.recordDraft` for the draft with the same
 * `Message-ID`, D-412) now points at it, so `readReceipts.forMessage` finds the opens. A message that moves (IMAP)
 * is a new row, and the link follows it.
 */
async function linkReadReceipt(
  ctx: MutationCtx,
  userId: string,
  rfcMessageId: string,
  messageId: Id<"messages">,
) {
  const row = await ctx.db
    .query("readReceipts")
    .withIndex("by_user_rfc", (q) => q.eq("userId", userId).eq("rfcMessageId", rfcMessageId))
    .first();
  if (row && row.messageId !== messageId) await ctx.db.patch(row._id, { messageId });
}

export async function upsertThreadsImpl(
  ctx: MutationCtx,
  account: Doc<"mailAccounts">,
  threads: ThreadUpsert[],
  deletes: string[] = [],
  deletedMessages: string[] = [],
  opts?: { recomputed?: Set<Id<"threads">>; batch?: RecomputeBatchCtx },
): Promise<UpsertResult> {
  if (threads.length > 100) throw appError("invalid_argument", "At most 100 threads per call.");
  if (deletedMessages.length > 400)
    throw appError("invalid_argument", "At most 400 deleted messages per call.");
  threads = await withDeletedMessages(ctx, account, threads, deletedMessages);
  const userId = account.userId;
  const now = Date.now();
  const result: UpsertResult = { written: 0, skippedStale: 0, newInbound: [] };
  const pushThreads: Id<"threads">[] = [];
  const contactBumps = new Map<string, ContactBump>();

  const uniqueProviderThreadIds = [...new Set(threads.map((tu) => tu.providerThreadId))];
  const [aiSettings, allRules, applyCtx, splits, vipSet, existingThreads] = await Promise.all([
    ctx.db
      .query("aiSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique(),
    ctx.db
      .query("rules")
      .withIndex("by_user_order", (q) => q.eq("userId", userId))
      .take(100),
    opts?.batch?.applyCtx ? Promise.resolve(opts.batch.applyCtx) : applyContextForAccount(ctx, account),
    opts?.batch?.splits
      ? Promise.resolve(opts.batch.splits)
      : ctx.db
          .query("splits")
          .withIndex("by_user_order", (q) => q.eq("userId", userId))
          .take(50),
    opts?.batch?.vipSet ? Promise.resolve(opts.batch.vipSet) : loadVipSet(ctx, userId),
    Promise.all(
      uniqueProviderThreadIds.map((providerThreadId) =>
        ctx.db
          .query("threads")
          .withIndex("by_account_provider", (q) =>
            q.eq("accountId", account._id).eq("providerThreadId", providerThreadId),
          )
          .unique(),
      ),
    ),
  ]);
  const triageOn = triageRouteKind(aiSettings) !== null;
  const rules = allRules.filter(
    (r) => r.enabled && (r.accountId === undefined || r.accountId === account._id),
  );
  const threadCache = new Map<string, Doc<"threads"> | null>(
    uniqueProviderThreadIds.map((id, i) => [id, existingThreads[i] ?? null]),
  );

  let batchRev = opts?.batch?.batchRev;
  const getRev = async () => (batchRev ??= await bumpRev(ctx, account._id));
  const batch: RecomputeBatchCtx = opts?.batch ?? {};
  batch.account = account;
  batch.applyCtx = applyCtx;
  batch.splits = splits;
  batch.vipSet = vipSet;

  for (const tu of threads) {
    let thread = threadCache.get(tu.providerThreadId) ?? null;
    if (
      thread?.providerVersion !== undefined &&
      tu.providerVersion !== undefined &&
      tu.providerVersion < thread.providerVersion
    ) {
      result.skippedStale++;
      continue;
    }
    const isNew = !thread;
    const removed = new Set(tu.removedProviderMessageIds ?? []);
    if (isNew && tu.messages.length === 0) continue;

    const rev = await getRev();
    batch.batchRev = rev;
    const previousSynced = thread?.syncedLabelKeys ?? [];
    if (!thread) {
      const baseThread = {
        userId,
        accountId: account._id,
        providerThreadId: tu.providerThreadId,
        subject: "",
        snippet: "",
        participants: [] as Addr[],
        isBulk: false,
        lastMessageAt: 0,
        sortAt: 0,
        messageCount: 0,
        unreadCount: 0,
        draftCount: 0,
        hasAttachments: false,
        syncedLabelKeys: [] as string[],
        labelKeys: [] as string[],
        pendingOpCount: 0,
        deletedPending: false,
        triageState: (triageOn ? "none" : "off") as "none" | "off",
        rev,
        updatedAt: now,
      };
      const id = await ctx.db.insert("threads", baseThread);
      thread = { _id: id, _creationTime: now, ...baseThread };
    }
    const threadId = thread._id;

    // 1. messages
    const newInboundMessages: Doc<"messages">[] = [];
    // Of those, the ones that arrived after the mailbox was connected. Initial sync, backfill, resync re-fetches
    // and search hits also insert messages Convex has not seen, but that is old mail: rules and push
    // notifications are for mail that arrives from now on (§4.4 steps 5 and 8, D-402).
    const arrivedMessages: Doc<"messages">[] = [];
    const listed = new Set<string>();
    let listUnsubscribe = thread.listUnsubscribe;

    const makeFields = (m: MessageUpsert) => ({
      userId,
      accountId: account._id,
      threadId,
      providerMessageId: m.providerMessageId,
      rfcMessageId: m.rfcMessageId?.replace(/^<|>$/g, ""),
      inReplyTo: m.inReplyTo?.replace(/^<|>$/g, ""),
      references: m.references.slice(-CAPS.references),
      from: m.from ? normAddr(m.from) : undefined,
      to: normAddrs(m.to),
      cc: normAddrs(m.cc),
      bcc: normAddrs(m.bcc),
      replyTo: normAddrs(m.replyTo),
      subject: truncate(m.subject, CAPS.subject),
      snippet: truncate(m.snippet, CAPS.snippet),
      date: m.date,
      labelKeys: cleanKeys(m.labelKeys),
      isUnread: m.isUnread,
      isDraft: m.isDraft,
      isOutbound: m.isOutbound,
      hasAttachments: m.hasAttachments,
      sizeBytes: m.sizeBytes,
      listId: m.listId,
      authSummary: m.authSummary,
      imapLocations: m.imapLocations,
      rev,
    });

    const recordNewMessageSideEffects = (
      m: MessageUpsert,
      fields: ReturnType<typeof makeFields>,
      id: Id<"messages">,
    ) => {
      const doc: Doc<"messages"> = { _id: id, _creationTime: now, ...fields };
      if (!m.isOutbound && !m.isDraft) {
        newInboundMessages.push(doc);
        if (arrivedSinceConnect(account, m.date)) arrivedMessages.push(doc);
      }
      // 6. contacts: recipients of outbound mail, senders of non-bulk inbound mail.
      if (m.isOutbound && !m.isDraft) {
        for (const a of [...fields.to, ...fields.cc]) recordContactBump(contactBumps, a, m.date, "sent");
      } else if (!m.isDraft && !m.listId && !m.listUnsubscribe && fields.from) {
        recordContactBump(contactBumps, fields.from, m.date, "received");
      }
      return doc;
    };

    let all: Doc<"messages">[];
    if (isNew) {
      // Deduplicate by providerMessageId within the same call (keep last) and insert directly.
      const deduped = new Map<string, MessageUpsert>();
      for (const m of tu.messages) {
        listed.add(m.providerMessageId);
        if (m.listUnsubscribe) listUnsubscribe = m.listUnsubscribe;
        deduped.set(m.providerMessageId, m);
      }
      const uniqueMsgs = [...deduped.values()];
      const inserted = await Promise.all(
        uniqueMsgs.map(async (m) => {
          const fields = makeFields(m);
          const id = await ctx.db.insert("messages", fields);
          if (m.isOutbound && !m.isDraft && fields.rfcMessageId) {
            await linkReadReceipt(ctx, userId, fields.rfcMessageId, id);
          }
          return recordNewMessageSideEffects(m, fields, id);
        }),
      );
      if (removed.size > 0) {
        const kept: Doc<"messages">[] = [];
        for (const doc of inserted) {
          if (removed.has(doc.providerMessageId)) {
            await ctx.db.delete(doc._id);
            await tombstone(ctx, account._id, "messages", doc._id);
          } else {
            kept.push(doc);
          }
        }
        all = kept;
      } else {
        all = inserted;
      }
      all.sort((a, b) => a.date - b.date);
    } else {
      const existingMsgs = await Promise.all(
        tu.messages.map((m) =>
          ctx.db
            .query("messages")
            .withIndex("by_account_provider", (q) =>
              q.eq("accountId", account._id).eq("providerMessageId", m.providerMessageId),
            )
            .unique(),
        ),
      );
      const seenInLoop = new Map<string, Id<"messages">>();
      for (let i = 0; i < tu.messages.length; i++) {
        const m = tu.messages[i]!;
        listed.add(m.providerMessageId);
        const fields = makeFields(m);
        if (m.listUnsubscribe) listUnsubscribe = m.listUnsubscribe;
        const existingId = seenInLoop.get(m.providerMessageId) ?? existingMsgs[i]?._id;
        if (existingId) {
          await ctx.db.replace(existingId, fields);
        } else {
          const id = await ctx.db.insert("messages", fields);
          seenInLoop.set(m.providerMessageId, id);
          if (m.isOutbound && !m.isDraft && fields.rfcMessageId)
            await linkReadReceipt(ctx, userId, fields.rfcMessageId, id);
          recordNewMessageSideEffects(m, fields, id);
        }
      }
      all = await ctx.db
        .query("messages")
        .withIndex("by_thread_date", (q) => q.eq("threadId", threadId))
        .collect();
      for (const m of all) {
        if (removed.has(m.providerMessageId) || (tu.complete && !listed.has(m.providerMessageId))) {
          await ctx.db.delete(m._id);
          await tombstone(ctx, account._id, "messages", m._id);
        }
      }
      all = all.filter(
        (m) => !(removed.has(m.providerMessageId) || (tu.complete && !listed.has(m.providerMessageId))),
      );
    }

    if (all.length === 0) {
      await deleteThreadCompletely(ctx, thread);
      threadCache.set(tu.providerThreadId, null);
      continue;
    }

    // 3. aggregates and provider-confirmed keys
    const agg = threadAggregates(all.slice(-200));
    const syncedLabelKeys = threadKeysFromMessages(all);
    const isBulk = agg.isBulk || listUnsubscribe !== undefined;
    // A conversation that synced while triage was off gets triaged once new inbound mail arrives (§12.5, D-413).
    const nextTriageState =
      thread.triageState === "off" && triageOn && newInboundMessages.length > 0
        ? ("none" as const)
        : thread.triageState;
    const threadPatch = {
      subject: agg.subject,
      snippet: agg.snippet,
      participants: agg.participants,
      lastFrom: agg.lastFrom,
      isBulk,
      listId: agg.listId,
      listUnsubscribe,
      lastMessageAt: agg.lastMessageAt,
      lastInboundAt: agg.lastInboundAt,
      lastOutboundAt: agg.lastOutboundAt,
      sortAt: Math.max(agg.lastMessageAt, thread.returnedAt ?? 0),
      messageCount: agg.messageCount,
      unreadCount: agg.unreadCount,
      draftCount: agg.draftCount,
      hasAttachments: agg.hasAttachments,
      syncedLabelKeys,
      providerVersion: tu.providerVersion ?? thread.providerVersion,
      triageState: nextTriageState,
      rev,
      updatedAt: now,
    };
    await ctx.db.patch(thread._id, threadPatch);
    thread = { ...thread, ...threadPatch };

    // search text lives apart from the thread (D-020)
    const searchFields = {
      userId,
      accountId: account._id,
      threadId: thread._id,
      text: threadSearchText(
        agg.subject,
        agg.participants,
        all.filter((m) => !m.isDraft).map((m) => m.snippet),
      ),
      inInbox: syncedLabelKeys.includes(SYS.inbox),
      isUnread: syncedLabelKeys.includes(SYS.unread),
      isStarred: syncedLabelKeys.includes(SYS.starred),
      hasAttachments: agg.hasAttachments,
      isOutbound: all.some((m) => m.isOutbound && !m.isDraft),
      lastMessageAt: agg.lastMessageAt,
    };
    let searchDoc: Doc<"threadSearch">;
    if (isNew) {
      const searchId = await ctx.db.insert("threadSearch", searchFields);
      searchDoc = { _id: searchId, _creationTime: now, ...searchFields };
    } else {
      const search = await ctx.db
        .query("threadSearch")
        .withIndex("by_thread", (q) => q.eq("threadId", threadId))
        .unique();
      if (search) {
        await ctx.db.replace(search._id, searchFields);
        searchDoc = { _id: search._id, _creationTime: search._creationTime, ...searchFields };
      } else {
        const searchId = await ctx.db.insert("threadSearch", searchFields);
        searchDoc = { _id: searchId, _creationTime: now, ...searchFields };
      }
    }

    // 4. snooze early wake and reminder skip (brand-new threads cannot have active timers)
    let threadStale = false;
    if (!isNew) {
      const firstInboundAt = newInboundMessages.reduce(
        (m, x) => Math.min(m, x.date),
        Number.POSITIVE_INFINITY,
      );
      const [snooze, reminder] = await Promise.all([
        activeTimer(ctx, thread._id, "snooze"),
        activeTimer(ctx, thread._id, "reminder"),
      ]);
      if (snooze) {
        const replied = firstInboundAt > snooze.anchorAt && Number.isFinite(firstInboundAt);
        const reAdded =
          syncedLabelKeys.includes(SYS.inbox) &&
          !previousSynced.includes(SYS.inbox) &&
          previousSynced.length > 0;
        if (replied || reAdded) {
          await fireTimer(ctx, snooze._id, { early: true });
          threadStale = true;
        }
      }
      if (
        reminder?.condition === "if_no_reply" &&
        Number.isFinite(firstInboundAt) &&
        firstInboundAt > reminder.anchorAt
      ) {
        if (reminder.scheduledFnId) await ctx.scheduler.cancel(reminder.scheduledFnId);
        await ctx.db.patch(reminder._id, { state: "skipped" });
        await ctx.db.patch(thread._id, { reminderAt: undefined });
        thread = { ...thread, reminderAt: undefined };
      }
    }

    // 5. filter rules on newly arrived inbound mail (D-046, D-402)
    let rulesEnqueued = false;
    if (arrivedMessages.length > 0 && rules.length > 0) {
      if (threadStale) {
        thread = (await ctx.db.get(thread._id))!;
        threadStale = false;
      }
      const facts = {
        fromEmail: thread.lastFrom?.email,
        participants: thread.participants.map((p) => p.email),
        labelKeys: syncedLabelKeys,
        triage: thread.triage
          ? { category: thread.triage.category, needsReply: thread.triage.needsReply }
          : undefined,
        isBulk: thread.isBulk,
        listId: thread.listId,
        subject: thread.subject,
        accountId: account._id,
        vip: isVipInSet(thread.lastFrom?.email, vipSet),
      };
      const newest = arrivedMessages[arrivedMessages.length - 1]!;
      for (const rule of rules) {
        if (!matchRule(rule.rule, facts)) continue;
        const clientOpId = `rule:${rule._id}:${newest._id}`;
        if ((await opsForClientOp(ctx, userId, clientOpId)).length > 0) continue;
        for (const action of rule.actions) {
          try {
            await enqueueThreadAction(ctx, {
              userId,
              account,
              thread,
              clientOpId,
              action: action as ThreadActionLike,
              batch,
            });
            rulesEnqueued = true;
            threadStale = true;
          } catch {
            // A rule that no longer fits the account (deleted label, wrong caps) is skipped, not fatal.
          }
        }
      }
    }

    // 7. visible state
    const freshNew = isNew && !rulesEnqueued;
    const visible = await recomputeThread(ctx, thread._id, {
      batch,
      thread: threadStale ? undefined : thread,
      search: searchDoc,
      isNew: freshNew,
      pendingOps: freshNew ? [] : undefined,
    });
    opts?.recomputed?.add(thread._id);
    if (visible) {
      thread = {
        ...thread,
        labelKeys: visible.labelKeys,
        split: visible.split,
        deletedPending: visible.deletedPending,
        rev: visible.rev,
      };
    }
    threadCache.set(tu.providerThreadId, thread);
    result.written++;
    if (newInboundMessages.length > 0) {
      const isInbox = visible?.labelKeys.includes(SYS.inbox) ?? false;
      result.newInbound.push({ threadId: thread._id, isInbox });
      if (isInbox && arrivedMessages.length > 0) pushThreads.push(thread._id);
    }
  }

  await flushContactBumps(ctx, userId, contactBumps);

  if (deletes.length > 0) {
    const toDelete = await Promise.all(
      deletes.map((providerThreadId) =>
        ctx.db
          .query("threads")
          .withIndex("by_account_provider", (q) =>
            q.eq("accountId", account._id).eq("providerThreadId", providerThreadId),
          )
          .unique(),
      ),
    );
    for (const t of toDelete) {
      if (t) await deleteThreadCompletely(ctx, t);
    }
  }

  // 8. push notifications for inbox threads with newly arrived mail, only for users with push tokens
  const inboxNew = pushThreads;
  if (inboxNew.length > 0 && account.status === "live") {
    const device = await ctx.db
      .query("devices")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) => q.neq(q.field("expoPushToken"), undefined))
      .first();
    if (device)
      await ctx.scheduler.runAfter(0, internal.notify.newMail, { userId, threadIds: inboxNew.slice(0, 20) });
  }
  return result;
}
