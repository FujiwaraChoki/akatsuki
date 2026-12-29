// The Convex functions the clients use, over the demo store, keyed by function name ("mail:home"). Typed against
// the real API, so a changed contract fails the type check here.
import type { api } from "@akatsuki/convex/api";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import type { MockStore } from "./store.ts";

// biome-ignore lint/suspicious/noExplicitAny: any function reference
type AnyRef = FunctionReference<any>;
type Handler<F extends AnyRef> = (store: MockStore, args: FunctionArgs<F>) => FunctionReturnType<F>;
/** Names the function a handler stands in for. */
const as =
  <F extends AnyRef>() =>
  (handler: Handler<F>): Handler<F> =>
    handler;

/** The cursor is the number of rows already shown. */
function page<T>(all: readonly T[], opts: { numItems: number; cursor: string | null }) {
  const from = Number(opts.cursor ?? 0) || 0;
  const to = from + opts.numItems;
  return { page: all.slice(from, to), isDone: to >= all.length, continueCursor: String(to) };
}

export const queries = {
  "me:get": as<typeof api.me.get>()((s) => s.me() as never),
  "accounts:list": as<typeof api.accounts.list>()((s) => s.accounts),
  "labels:list": as<typeof api.labels.list>()((s) => s.labels as never),
  "splits:list": as<typeof api.splits.list>()((s) => s.splits),
  "identities:list": as<typeof api.identities.list>()((s, a) =>
    a.accountId ? s.extras.identities.filter((i) => i.accountId === a.accountId) : s.extras.identities,
  ),
  "snippets:list": as<typeof api.snippets.list>()((s) => s.extras.snippets),
  "rules:list": as<typeof api.rules.list>()((s) => s.extras.rules),
  "devices:list": as<typeof api.devices.list>()((s) => s.extras.devices),
  "mail:home": as<typeof api.mail.home>()((s, a) => s.home(a.dayStart, a.accountId)),
  "mail:listThreads": as<typeof api.mail.listThreads>()((s, a) => page(s.list(a.view), a.paginationOpts)),
  "mail:getThread": as<typeof api.mail.getThread>()((s, a) => s.thread(a.threadId) as never),
  "mail:unreadCounts": as<typeof api.mail.unreadCounts>()((s, a) => s.unreadCounts(a.labelKeys, a.accountId)),
  "mail:listTimers": as<typeof api.mail.listTimers>()((s, a) =>
    s.timers.filter((t) => t.kind === a.kind).sort((x, y) => x.fireAt - y.fireAt),
  ),
  "search:threads": as<typeof api.search.threads>()((s, a) => {
    const { rows, unsupported, ast } = s.search(a.q, a.nowAt, a.accountId);
    return { ...page(rows, a.paginationOpts), unsupported, ast } as never;
  }),
  "contacts:search": as<typeof api.contacts.search>()((s, a) => s.contacts(a.q, a.limit ?? 6) as never),
  "senderPrefs:get": as<typeof api.senderPrefs.get>()((s, a) => {
    const sender = a.sender.toLowerCase();
    const p = s.senderPrefs.get(sender);
    const blocked = s.extras.blocked.has(sender);
    const vip = p?.vip ?? s.scenario.vips.has(sender);
    if (!p && !blocked && !vip) return null;
    return { sender, allowRemoteImages: p?.allowRemoteImages ?? false, vip, blocked } as never;
  }),
  "ops:failures": as<typeof api.ops.failures>()((s) => s.failures as never),
  "ai:getSettings": as<typeof api.ai.getSettings>()((s) => s.extras.aiSettings),
  "vault:state": as<typeof api.vault.state>()((s, a) => s.extras.vaultState(a.deviceId)),
  "vault:correspondents": as<typeof api.vault.correspondents>()((s, a) => s.correspondents(a.emails)),
  "ee/billing:entitlement": as<typeof api.ee.billing.entitlement>()((s) => s.extras.billing as never),
  "sends:list": as<typeof api.sends.list>()((s, a) =>
    s.extras.sends.filter((x) =>
      a.states ? (a.states as string[]).includes(x.state) : x.state !== "cancelled",
    ),
  ),
  "sends:status": as<typeof api.sends.status>()(
    (s, a) => s.extras.sends.find((x) => x.clientSendId === a.clientSendId)?.state ?? null,
  ),
  "drafts:get": as<typeof api.drafts.get>()((s, a) => s.extras.drafts.get(a.clientDraftId)?.meta ?? null),
  "drafts:list": as<typeof api.drafts.list>()((s, a) =>
    page(
      [...s.extras.drafts.values()]
        .map((d) => d.meta)
        .filter((d) => d.state === "editing")
        .sort((x, y) => y.updatedAt - x.updatedAt),
      a.paginationOpts,
    ),
  ),
  "readReceipts:forMessage": as<typeof api.readReceipts.forMessage>()(() => null),
};

export const mutations = {
  "mail:apply": as<typeof api.mail.apply>()(
    (s, a) => s.apply(a.clientOpId, a.threadIds, a.action as never) as never,
  ),
  "mail:undo": as<typeof api.mail.undo>()((s, a) => s.undo(a.clientOpId, a.undoClientOpId) as never),
  "mail:snooze": as<typeof api.mail.snooze>()(
    (s, a) => s.snooze(a.clientOpId, a.threadIds, a.until, a.returnUnread) as never,
  ),
  "mail:unsnooze": as<typeof api.mail.unsnooze>()((s, a) => s.unsnooze(a.clientOpId, a.threadIds) as never),
  "mail:setReminder": as<typeof api.mail.setReminder>()(
    (s, a) => s.setReminder(a.threadId, a.at, a.condition, a.note) as never,
  ),
  "mail:cancelReminder": as<typeof api.mail.cancelReminder>()((s, a) => s.cancelTimer(a.timerId) as never),
  "me:bootstrap": as<typeof api.me.bootstrap>()(() => null as never),
  "me:updatePrefs": as<typeof api.me.updatePrefs>()((s, a) => s.updatePrefs(a.patch) as never),
  "me:updateProfile": as<typeof api.me.updateProfile>()((s, a) => s.updateProfile(a) as never),
  "me:deleteAccount": as<typeof api.me.deleteAccount>()((s) => s.removeAccounts() as never),
  "ops:ackFailure": as<typeof api.ops.ackFailure>()((s, a) => s.ackFailure(a.opIds) as never),
  "ops:retry": as<typeof api.ops.retry>()((s, a) => s.retry(a.opId, a.clientOpId) as never),
  "senderPrefs:set": as<typeof api.senderPrefs.set>()((s, a) => {
    const { sender, blocked, ...patch } = a;
    s.setSenderPref(sender.toLowerCase(), patch);
    if (blocked !== undefined) {
      if (blocked) s.extras.blocked.add(sender.toLowerCase());
      else s.extras.blocked.delete(sender.toLowerCase());
      s.emit();
    }
    return null as never;
  }),
  "devices:register": as<typeof api.devices.register>()((s, a) => s.extras.registerDevice(a) as never),
  "devices:remove": as<typeof api.devices.remove>()((s, a) => s.extras.removeDevice(a.deviceId) as never),
  "drafts:discard": as<typeof api.drafts.discard>()(
    (s, a) => s.extras.discardDraft(a.clientDraftId) as never,
  ),
  "sends:cancel": as<typeof api.sends.cancel>()((s, a) => s.extras.cancelSend(a.clientSendId)),
  "sends:reschedule": as<typeof api.sends.reschedule>()(
    (s, a) => s.extras.rescheduleSend(a.clientSendId, a.sendAt) as never,
  ),
  "sends:resolveUnknown": as<typeof api.sends.resolveUnknown>()(
    (s, a) => s.extras.resolveUnknown(a.clientSendId, a.resolution) as never,
  ),
  "splits:save": as<typeof api.splits.save>()((s, a) => s.saveSplit(a)),
  "splits:remove": as<typeof api.splits.remove>()((s, a) => s.removeSplit(a.splitId) as never),
  "splits:reorder": as<typeof api.splits.reorder>()((s, a) => s.reorderSplits(a.order) as never),
  "rules:save": as<typeof api.rules.save>()((s, a) => s.extras.saveRule(a as never)),
  "rules:remove": as<typeof api.rules.remove>()((s, a) => s.extras.removeRule(a.ruleId) as never),
  "snippets:save": as<typeof api.snippets.save>()((s, a) => s.extras.saveSnippet(a)),
  "snippets:remove": as<typeof api.snippets.remove>()((s, a) => s.extras.removeSnippet(a.snippetId) as never),
  "snippets:markUsed": as<typeof api.snippets.markUsed>()(
    (s, a) => s.extras.markSnippetUsed(a.snippetId) as never,
  ),
  "labels:create": as<typeof api.labels.create>()((s, a) => s.createLabel(a.accountId, a.name) as never),
  "labels:rename": as<typeof api.labels.rename>()((s, a) => s.renameLabel(a.labelId, a.name) as never),
  "labels:remove": as<typeof api.labels.remove>()((s, a) => s.removeLabel(a.labelId) as never),
  "identities:update": as<typeof api.identities.update>()((s, a) => s.extras.updateIdentity(a) as never),
  "accounts:update": as<typeof api.accounts.update>()((s, a) => {
    const { accountId, ...patch } = a;
    return s.patchAccount(accountId, patch) as never;
  }),
  "accounts:setBackfillHorizon": as<typeof api.accounts.setBackfillHorizon>()(
    (s, a) => s.patchAccount(a.accountId, { backfillHorizonAt: a.horizonAt }) as never,
  ),
  "accounts:remove": as<typeof api.accounts.remove>()(
    (s, a) => s.patchAccount(a.accountId, { status: "removing" }) as never,
  ),
  "ai:saveSettings": as<typeof api.ai.saveSettings>()((s, a) => s.extras.saveAi(a) as never),
  "ai:claimTriage": as<typeof api.ai.claimTriage>()(() => []),
  "ai:setTriage": as<typeof api.ai.setTriage>()((s, a) => s.setTriage(a.results) as never),
  "vault:enroll": as<typeof api.vault.enroll>()((s, a) => s.extras.vaultEnroll(a as never) as never),
  "vault:approve": as<typeof api.vault.approve>()((s, a) => s.extras.vaultApprove(a) as never),
  "vault:saveMemory": as<typeof api.vault.saveMemory>()((s, a) => s.extras.vaultSaveMemory(a) as never),
  "vault:removeDevice": as<typeof api.vault.removeDevice>()(
    (s, a) => s.extras.vaultRemoveDevice(a.deviceId) as never,
  ),
  "vault:forget": as<typeof api.vault.forget>()((s) => s.extras.vaultForget() as never),
};

export type QueryName = keyof typeof queries;
export type MutationName = keyof typeof mutations;
