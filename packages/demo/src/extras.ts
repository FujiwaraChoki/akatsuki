// Part-2 state of the mock backend: identities, drafts and sends (with the undo window), snippets, rules,
// devices and sessions, AI settings, billing, and a canned apps/api (AI streams, transcription, checkout).
// Same semantics as the contract (§4.2, §7.2, §8, §10): CAS on draft versions, a `cancelled` tombstone when
// Undo beats `/v1/send`, `too_late` once a send is due. Every value is invented.
import { SYS, type ThreadAction } from "@akatsuki/mail-model";
import type { VaultBackend, VaultStateView } from "@akatsuki/vault/sync";
import {
  type AaspEvent,
  type AdoptResponse,
  type DraftContent,
  type DraftPut,
  type DraftSaved,
  type SendAccepted,
  type SendRequest,
  type StreamedAiFeature,
  WireError,
} from "@akatsuki/wire";
import type { MockStore } from "./store.ts";
import type {
  AccountId,
  AiSettingsPatch,
  AiSettingsView,
  ApiService,
  BillingInfo,
  DeviceView,
  DraftMeta,
  IdentityView,
  MailAccountView,
  MessageId,
  MessageMeta,
  Rule,
  RuleView,
  ScheduledSendView,
  SessionInfo,
  SnippetView,
  ThreadDetail,
  ThreadId,
} from "./types.ts";

export type MockPlan = "trialing" | "active" | "none" | "selfhost";

const DAY = 86_400_000;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const err = (code: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(code), { code, data: { code, ...extra }, ...extra });

export function billingFor(plan: MockPlan, now: number): BillingInfo {
  const usage = {
    period: new Date(now).toISOString().slice(0, 7),
    usedMicros: 1_240_000,
    limitMicros: 8_000_000,
  };
  switch (plan) {
    case "trialing":
      return {
        entitlement: { state: "trialing", hostedSync: true, managedAi: true, until: now + 12 * DAY },
        billing: {
          status: "trialing",
          trialEnd: now + 12 * DAY,
          cancelAtPeriodEnd: false,
          trialUsedAt: now - 2 * DAY,
        },
        aiUsage: { ...usage, limitMicros: 1_000_000, usedMicros: 210_000 },
      };
    case "active":
      return {
        entitlement: { state: "active", hostedSync: true, managedAi: true, until: now + 33 * DAY },
        billing: {
          status: "active",
          currentPeriodEnd: now + 30 * DAY,
          cancelAtPeriodEnd: false,
          trialUsedAt: now - 60 * DAY,
        },
        aiUsage: usage,
      };
    case "none":
      return {
        entitlement: { state: "none", hostedSync: false, managedAi: false, until: 0 },
        billing: { status: "none", cancelAtPeriodEnd: false },
        aiUsage: { ...usage, usedMicros: 0, limitMicros: 0 },
      };
    case "selfhost":
      return {
        entitlement: {
          state: "selfhost",
          hostedSync: true,
          managedAi: false,
          until: Number.MAX_SAFE_INTEGER,
        },
        billing: { status: "none", cancelAtPeriodEnd: false },
        aiUsage: { ...usage, usedMicros: 0, limitMicros: 0 },
      };
  }
}

interface StoredDraft {
  meta: DraftMeta;
  content: DraftContent;
}

export class MockExtras {
  identities: IdentityView[] = [];
  snippets: SnippetView[] = [];
  rules: RuleView[] = [];
  devices: DeviceView[] = [];
  sessions: SessionInfo[] = [];
  aiSettings: AiSettingsView | null = null;
  /** The memory vault (convex/vault.ts): public keys, wrapped keys and one opaque blob. */
  vaultDevices: {
    deviceId: string;
    name: string;
    publicKey: string;
    keyId?: string;
    wrappedKey?: string;
    createdAt: number;
  }[] = [];
  vaultMemory: { keyId: string; blob: string; rev: number; updatedAt: number } | null = null;
  /** Every feature request the canned apps/api saw (tests assert on what left the device). */
  aiRequests: { feature: string; vars: Record<string, unknown> }[] = [];
  billing: BillingInfo;
  plan: MockPlan;
  blocked = new Set<string>();
  drafts = new Map<string, StoredDraft>();
  sends: ScheduledSendView[] = [];
  private sendTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private seq = 0;
  private transcripts = 0;

  constructor(
    private store: MockStore,
    plan: MockPlan,
  ) {
    this.plan = plan;
    this.billing = billingFor(plan, store.now());
    this.snippets = [
      {
        _id: "snp1" as never,
        _creationTime: 0,
        name: "Thanks, will review",
        shortcut: "thx",
        bodyHtml: "<p>Thanks {{first_name}}, I will review this and get back to you by {{day}}.</p>",
        variables: ["first_name", "day"],
        useCount: 3,
        updatedAt: 0,
      },
      {
        _id: "snp2" as never,
        _creationTime: 0,
        name: "Schedule a call",
        shortcut: "call",
        subject: "Quick call?",
        bodyHtml: "<p>Hi {{first_name}},</p><p>Do you have 20 minutes this week for a call?</p>",
        variables: ["first_name"],
        useCount: 1,
        updatedAt: 0,
      },
    ];
    const now = store.now();
    this.sessions = [
      {
        id: "ses1",
        token: "tok-current",
        userAgent: "This browser",
        createdAt: now - 3 * DAY,
        expiresAt: now + 27 * DAY,
        current: true,
      },
      {
        id: "ses2",
        token: "tok-desktop",
        userAgent: "Akatsuki desktop on Linux",
        createdAt: now - 9 * DAY,
        expiresAt: now + 21 * DAY,
        current: false,
      },
    ];
  }

  private emit() {
    this.store.emit();
  }

  /** Rebuilds per-account rows after accounts change (connect, sign-out). */
  syncAccounts(accounts: readonly MailAccountView[]) {
    this.identities = accounts.map((a, i) => {
      const existing = this.identities.find((x) => x.accountId === a._id);
      return (
        existing ?? {
          _id: `idn${i + 1}` as never,
          _creationTime: 0,
          accountId: a._id,
          email: a.email,
          name: this.store.scenario.user.name,
          signatureHtml: this.store.scenario.signatureHtml(a),
          isDefault: true,
        }
      );
    });
  }

  /** Forgets drafts and sends (the mailbox was built again). */
  clearOutgoing() {
    for (const t of this.sendTimers.values()) clearTimeout(t);
    this.sendTimers.clear();
    this.drafts.clear();
    this.sends = [];
  }

  setPlan(plan: MockPlan) {
    this.plan = plan;
    this.store.session.plan = plan;
    this.store.save();
    this.billing = billingFor(plan, this.store.now());
    this.emit();
  }

  // ───────────── drafts and sends (§10.1–10.3) ─────────────

  putDraft(clientDraftId: string, put: DraftPut): DraftSaved {
    const cur = this.drafts.get(clientDraftId);
    const version = cur?.meta.version ?? 0;
    if (put.baseVersion !== version) throw err("draft_version_conflict", { version });
    if (cur && cur.meta.state !== "editing" && cur.meta.state !== "discarded") throw err("invalid_argument");
    const now = this.store.now();
    const rfcMessageId =
      cur?.meta.rfcMessageId ?? `${clientDraftId}@${put.draft.identityEmail.split("@")[1] ?? "example.com"}`;
    const replyTo = put.draft.inReplyToMessageId ? this.messageById(put.draft.inReplyToMessageId) : null;
    const meta: DraftMeta = {
      _id: (cur?.meta._id ?? `drf${++this.seq}`) as never,
      _creationTime: cur?.meta._creationTime ?? now,
      accountId: put.draft.accountId,
      clientDraftId,
      ...(replyTo && { threadId: replyTo.threadId, replyToMessageId: replyTo._id }),
      providerDraftId: cur?.meta.providerDraftId ?? `pd-${clientDraftId.slice(0, 8)}`,
      rfcMessageId,
      version: version + 1,
      subject: put.draft.subject,
      to: put.draft.to,
      cc: put.draft.cc,
      bcc: put.draft.bcc,
      state: "editing",
      updatedByDeviceId: put.deviceId,
      updatedAt: now,
    };
    this.drafts.set(clientDraftId, { meta, content: put.draft });
    this.emit();
    return { draftId: meta._id, version: meta.version, providerDraftId: meta.providerDraftId!, rfcMessageId };
  }

  /**
   * The provider's copy of a draft that waits for its time: a conversation of its own with one message. It is not in
   * any list; a client reaches it through `threadId` of the draft, as with the real server.
   */
  draftThread(threadId: string): ThreadDetail | null {
    const d = [...this.drafts.values()].find((x) => x.meta.threadId === threadId && !x.meta.replyToMessageId);
    const a = d && this.store.account(d.meta.accountId);
    if (!d || !a) return null;
    const from = { name: this.store.scenario.user.name, email: d.content.identityEmail };
    const message: MessageMeta = {
      _id: `${threadId}.draft` as never,
      _creationTime: d.meta._creationTime,
      accountId: a._id,
      threadId: threadId as never,
      providerMessageId: `${threadId}.draft`,
      rfcMessageId: d.meta.rfcMessageId,
      references: [],
      from,
      to: d.meta.to,
      cc: d.meta.cc,
      bcc: d.meta.bcc,
      replyTo: [],
      subject: d.meta.subject,
      snippet: d.content.text.slice(0, 160),
      date: d.meta.updatedAt,
      labelKeys: [SYS.drafts],
      isUnread: false,
      isDraft: true,
      isOutbound: true,
      hasAttachments: d.content.attachments.length > 0,
    };
    return {
      thread: {
        _id: threadId as never,
        accountId: a._id,
        subject: message.subject,
        snippet: message.snippet,
        participants: [from, ...message.to],
        lastFrom: from,
        lastMessageAt: message.date,
        sortAt: message.date,
        messageCount: 1,
        unreadCount: 0,
        draftCount: 1,
        hasAttachments: message.hasAttachments,
        isBulk: false,
        labelKeys: [SYS.drafts],
        pendingOpCount: 0,
      },
      account: { _id: a._id, provider: a.provider, email: a.email, caps: a.caps },
      messages: [message],
      truncated: false,
      pendingOps: [],
      timers: [],
    };
  }

  adoptDraft(clientDraftId: string, messageId: MessageId): AdoptResponse {
    const kept = this.drafts.get(clientDraftId);
    if (kept?.meta.threadId && messageId === `${kept.meta.threadId}.draft`)
      return { draft: kept.content, version: kept.meta.version };
    const m = this.messageById(messageId);
    if (!m) throw err("not_found");
    const content: DraftContent = {
      accountId: m.accountId,
      identityEmail: this.store.account(m.accountId)?.email ?? this.store.scenario.user.email,
      to: m.to,
      cc: m.cc,
      bcc: m.bcc,
      subject: m.subject,
      html: null,
      text:
        this.store.scenario.name === "classic"
          ? m.snippet
          : (this.store.scenario.body(m, { remoteImages: false }).text ?? m.snippet),
      ...(m.inReplyTo && this.answered(m)),
      attachments: [],
    };
    const existing = this.drafts.get(clientDraftId);
    const version = existing?.meta.version ?? 1;
    if (!existing) {
      this.drafts.set(clientDraftId, {
        meta: {
          _id: `drf${++this.seq}` as never,
          _creationTime: this.store.now(),
          accountId: m.accountId,
          clientDraftId,
          threadId: m.threadId,
          rfcMessageId: `${clientDraftId}@example.com`,
          version,
          subject: m.subject,
          to: m.to,
          cc: m.cc,
          bcc: m.bcc,
          state: "editing",
          updatedAt: this.store.now(),
        },
        content,
      });
    }
    return { draft: content, version };
  }

  discardDraft(clientDraftId: string) {
    const d = this.drafts.get(clientDraftId);
    if (d) d.meta = { ...d.meta, state: "discarded" };
    this.emit();
    return { opId: `op-discard-${clientDraftId}` };
  }

  send(req: SendRequest): SendAccepted {
    const now = this.store.now();
    const existing = this.sends.find((s) => s.clientSendId === req.clientSendId);
    if (existing?.state === "cancelled" && !existing.draftId)
      return { sendId: existing._id, sendAt: 0, state: "cancelled" };
    if (existing) return { sendId: existing._id, sendAt: existing.sendAt, state: existing.state as never };
    if (req.draft)
      this.putDraft(req.clientDraftId, {
        baseVersion: req.baseVersion,
        draft: req.draft,
        deviceId: req.deviceId,
      });
    const d = this.drafts.get(req.clientDraftId);
    if (!d) throw err("not_found");
    const kind = req.sendAt ? "later" : "undo";
    const sendAt = req.sendAt ?? now + req.undoSeconds * 1000;
    const due = kind === "undo" && req.undoSeconds === 0;
    const row: ScheduledSendView = {
      _id: `snd${++this.seq}` as never,
      _creationTime: now,
      accountId: d.meta.accountId,
      clientSendId: req.clientSendId,
      draftId: d.meta._id,
      kind,
      sendAt,
      state: due ? "due" : "scheduled",
      preview: { subject: d.meta.subject, to: d.meta.to },
      createdAt: now,
    };
    this.sends = [...this.sends, row];
    d.meta = { ...d.meta, state: due ? "sending" : "scheduled" };
    this.schedule(row, due ? 0 : Math.max(0, sendAt - now));
    this.emit();
    return { sendId: row._id, sendAt, state: row.state as "scheduled" | "due" };
  }

  private schedule(row: ScheduledSendView, ms: number) {
    const prev = this.sendTimers.get(row.clientSendId);
    if (prev) clearTimeout(prev);
    // setTimeout holds 24.8 days at most: a later send waits in steps.
    const wait = Math.min(ms, 2_000_000_000);
    this.sendTimers.set(
      row.clientSendId,
      setTimeout(() => (ms > wait ? this.schedule(row, ms - wait) : this.deliver(row.clientSendId)), wait),
    );
  }

  cancelSend(clientSendId: string): { result: "cancelled" | "too_late" } {
    const row = this.sends.find((s) => s.clientSendId === clientSendId);
    if (!row) {
      // Undo pressed before /v1/send finished: a tombstone that send() will see (§10.3).
      this.sends = [
        ...this.sends,
        {
          _id: `snd${++this.seq}` as never,
          _creationTime: this.store.now(),
          clientSendId,
          kind: "undo",
          sendAt: 0,
          state: "cancelled",
          preview: { subject: "", to: [] },
          createdAt: this.store.now(),
        },
      ];
      this.emit();
      return { result: "cancelled" };
    }
    if (row.state !== "scheduled") return { result: row.state === "cancelled" ? "cancelled" : "too_late" };
    const t = this.sendTimers.get(clientSendId);
    if (t) clearTimeout(t);
    this.patchSend(clientSendId, { state: "cancelled" });
    const d = [...this.drafts.values()].find((x) => x.meta._id === row.draftId);
    if (d) d.meta = { ...d.meta, state: "editing" };
    this.emit();
    return { result: "cancelled" };
  }

  rescheduleSend(clientSendId: string, sendAt: number) {
    const row = this.sends.find((s) => s.clientSendId === clientSendId);
    if (row?.state !== "scheduled") throw err("invalid_argument");
    this.patchSend(clientSendId, { sendAt });
    this.schedule({ ...row!, sendAt }, Math.max(0, sendAt - this.store.now()));
    this.emit();
  }

  resolveUnknown(clientSendId: string, resolution: "was_sent" | "discard") {
    this.patchSend(clientSendId, { state: resolution === "was_sent" ? "sent" : "cancelled" });
    this.emit();
  }

  private patchSend(clientSendId: string, patch: Partial<ScheduledSendView>) {
    this.sends = this.sends.map((s) => (s.clientSendId === clientSendId ? { ...s, ...patch } : s));
  }

  /** The send leaves: the draft becomes a sent message in its thread (or a new thread). */
  private deliver(clientSendId: string) {
    const row = this.sends.find((s) => s.clientSendId === clientSendId);
    if (!row || (row.state !== "scheduled" && row.state !== "due")) return;
    const d = [...this.drafts.values()].find((x) => x.meta._id === row.draftId);
    if (!d) {
      this.patchSend(clientSendId, {
        state: "failed",
        error: { code: "draft_deleted", message: "The draft was deleted.", retryable: false },
      });
      this.emit();
      return;
    }
    const now = this.store.now();
    const account = this.store.account(d.meta.accountId);
    const user = this.store.scenario.user;
    const from = {
      name: this.store.session.name ?? user.name,
      email: d.content.identityEmail || account?.email || user.email,
    };
    const reply = d.content.inReplyToMessageId ? this.messageById(d.content.inReplyToMessageId) : null;
    let thread = reply ? this.store.threads.get(reply.threadId) : undefined;
    if (!thread) {
      const tid = `thrs${++this.seq}` as ThreadId;
      thread = {
        row: {
          _id: tid,
          accountId: d.meta.accountId,
          subject: d.meta.subject,
          snippet: "",
          participants: [...d.meta.to, from],
          lastMessageAt: now,
          sortAt: now,
          messageCount: 0,
          unreadCount: 0,
          draftCount: 0,
          hasAttachments: false,
          isBulk: false,
          labelKeys: [],
          pendingOpCount: 0,
        },
        messages: [],
      };
      this.store.threads.set(tid, thread);
    }
    const t = thread;
    const msg: MessageMeta = {
      _id: `${t.row._id}m${t.messages.length}s` as MessageId,
      _creationTime: now,
      accountId: t.row.accountId,
      threadId: t.row._id,
      providerMessageId: `sent-${clientSendId}`,
      rfcMessageId: d.meta.rfcMessageId,
      references: [],
      from,
      to: d.content.to,
      cc: d.content.cc,
      bcc: d.content.bcc,
      replyTo: [],
      subject: d.content.subject,
      snippet: d.content.text.replace(/\s+/g, " ").trim().slice(0, 200),
      date: now,
      labelKeys: [SYS.sent],
      isUnread: false,
      isDraft: false,
      isOutbound: true,
      hasAttachments: d.content.attachments.length > 0,
    } as MessageMeta;
    this.store.sentBodies.set(msg._id, d.content);
    t.messages = [...t.messages, msg];
    const keys = new Set([...t.row.labelKeys, SYS.sent]);
    t.row = {
      ...t.row,
      snippet: msg.snippet,
      lastFrom: from,
      lastMessageAt: now,
      sortAt: Math.max(t.row.sortAt, now),
      messageCount: t.messages.length,
      labelKeys: [...keys].sort(),
      hasAttachments: t.row.hasAttachments || msg.hasAttachments,
    };
    d.meta = { ...d.meta, state: "sent", threadId: t.row._id };
    this.patchSend(clientSendId, { state: "sent", sentProviderMessageId: msg.providerMessageId });
    this.emit();
  }

  /** The message a saved draft answers: the newest one before it in its conversation. */
  private answered(draft: MessageMeta): { inReplyToMessageId?: MessageId } {
    const list = this.store.threads.get(draft.threadId)?.messages ?? [];
    const target = list.filter((x) => !x.isDraft && x.date <= draft.date).at(-1);
    return target ? { inReplyToMessageId: target._id } : {};
  }

  messageById(id: string): MessageMeta | null {
    for (const t of this.store.threads.values()) {
      const m = t.messages.find((x) => x._id === id);
      if (m) return m;
    }
    return null;
  }

  // ───────────── settings rows ─────────────

  saveSnippet(
    a: Omit<SnippetView, "_id" | "_creationTime" | "useCount" | "updatedAt"> & { snippetId?: string },
  ) {
    const now = this.store.now();
    const { snippetId, ...fields } = a;
    if (snippetId)
      this.snippets = this.snippets.map((s) =>
        s._id === snippetId ? { ...s, ...fields, updatedAt: now } : s,
      );
    else
      this.snippets = [
        ...this.snippets,
        { _id: `snp${++this.seq}` as never, _creationTime: now, useCount: 0, updatedAt: now, ...fields },
      ];
    this.emit();
    return { snippetId: (snippetId ?? this.snippets[this.snippets.length - 1]!._id) as never };
  }

  saveRule(a: {
    ruleId?: string;
    accountId?: AccountId;
    name: string;
    enabled: boolean;
    order: number;
    rule: Rule;
    actions: ThreadAction[];
  }) {
    const { ruleId, ...fields } = a;
    if (ruleId)
      this.rules = this.rules.map((r) => (r._id === ruleId ? ({ ...r, ...fields } as RuleView) : r));
    else
      this.rules = [
        ...this.rules,
        { _id: `rul${++this.seq}` as never, _creationTime: this.store.now(), ...fields } as RuleView,
      ];
    this.emit();
    return { ruleId: (ruleId ?? this.rules[this.rules.length - 1]!._id) as never };
  }

  saveAi(patch: AiSettingsPatch) {
    const cur: AiSettingsView = this.aiSettings ?? {
      _id: "ais1" as never,
      _creationTime: 0,
      profiles: [],
      routes: [],
      consent: { autoTriage: false, syncVoiceProfile: false },
      updatedAt: 0,
    };
    const { voiceProfile, ...rest } = patch;
    const next: AiSettingsView = { ...cur, ...rest, updatedAt: this.store.now() };
    if (voiceProfile === null) delete next.voiceProfile;
    else if (voiceProfile !== undefined) {
      if (!next.consent.syncVoiceProfile) throw err("invalid_argument");
      next.voiceProfile = voiceProfile;
    }
    for (const p of next.profiles)
      if (p.baseUrl && (/[?#]/.test(p.baseUrl) || /\/\/[^/]*@/.test(p.baseUrl)))
        throw err("invalid_argument");
    this.aiSettings = next;
    this.store.save();
    this.emit();
  }

  registerDevice(a: { deviceId: string; kind: DeviceView["kind"]; name: string; appVersion: string }) {
    if (!this.devices.some((d) => d.deviceId === a.deviceId))
      this.devices = [
        ...this.devices,
        {
          _id: `dev${this.devices.length + 1}` as never,
          _creationTime: this.store.now(),
          deviceId: a.deviceId,
          kind: a.kind,
          name: a.name,
          appVersion: a.appVersion,
          lastSeenAt: this.store.now(),
        },
      ];
    this.emit();
    return null;
  }

  removeDevice(deviceId: string) {
    this.devices = this.devices.filter((d) => d.deviceId !== deviceId);
    this.emit();
  }

  removeRule(ruleId: string) {
    this.rules = this.rules.filter((r) => r._id !== ruleId);
    this.emit();
  }

  removeSnippet(snippetId: string) {
    this.snippets = this.snippets.filter((s) => s._id !== snippetId);
    this.emit();
  }

  markSnippetUsed(snippetId: string) {
    this.snippets = this.snippets.map((s) =>
      s._id === snippetId ? { ...s, useCount: s.useCount + 1, lastUsedAt: this.store.now() } : s,
    );
    this.emit();
  }

  updateIdentity(a: Partial<IdentityView> & { identityId: string }) {
    const { identityId, ...patch } = a;
    const target = this.identities.find((i) => i._id === identityId);
    this.identities = this.identities.map((i) =>
      i._id === identityId
        ? { ...i, ...patch }
        : patch.isDefault && target && i.accountId === target.accountId
          ? { ...i, isDefault: false }
          : i,
    );
    this.emit();
  }

  // ───────────── vault (same rules as convex/vault.ts) ─────────────

  private vaultKeyId(): string | null {
    if (this.vaultMemory) return this.vaultMemory.keyId;
    return this.vaultDevices.find((d) => d.wrappedKey && d.keyId)?.keyId ?? null;
  }

  vaultState(deviceId: string): VaultStateView {
    const keyId = this.vaultKeyId();
    return {
      keyId,
      devices: this.vaultDevices.map((d) => {
        const approved = !!d.wrappedKey && keyId !== null && d.keyId === keyId;
        return {
          deviceId: d.deviceId,
          name: d.name,
          publicKey: d.publicKey,
          approved,
          ...(approved && d.deviceId === deviceId ? { wrappedKey: d.wrappedKey } : {}),
          createdAt: d.createdAt,
        };
      }),
      memory: this.vaultMemory
        ? { blob: this.vaultMemory.blob, rev: this.vaultMemory.rev, updatedAt: this.vaultMemory.updatedAt }
        : null,
    };
  }

  vaultEnroll(a: Parameters<VaultBackend["enroll"]>[0]) {
    const current = this.vaultKeyId();
    if (a.wrappedKey !== undefined) {
      if (a.reset) {
        this.vaultMemory = null;
        this.vaultDevices = this.vaultDevices.map((d) =>
          d.deviceId === a.deviceId ? d : { ...d, keyId: undefined, wrappedKey: undefined },
        );
      } else if (current !== null && current !== a.keyId) throw err("version_conflict");
    }
    const existing = this.vaultDevices.find((d) => d.deviceId === a.deviceId);
    const holds = a.wrappedKey !== undefined ? { keyId: a.keyId, wrappedKey: a.wrappedKey } : null;
    if (existing) {
      const same = existing.publicKey === a.publicKey;
      Object.assign(existing, { name: a.name, publicKey: a.publicKey });
      if (holds) Object.assign(existing, holds);
      else if (!same) Object.assign(existing, { keyId: undefined, wrappedKey: undefined });
    } else
      this.vaultDevices.push({
        deviceId: a.deviceId,
        name: a.name,
        publicKey: a.publicKey,
        createdAt: this.store.now(),
        ...(holds ?? {}),
      });
    this.emit();
  }

  vaultApprove(a: Parameters<VaultBackend["approve"]>[0]) {
    const current = this.vaultKeyId();
    const from = this.vaultDevices.find((d) => d.deviceId === a.fromDeviceId);
    if (!from?.wrappedKey || from.keyId !== current || a.keyId !== current) throw err("invalid_action");
    const target = this.vaultDevices.find((d) => d.deviceId === a.deviceId);
    if (!target) throw err("not_found");
    if (target.publicKey !== a.publicKey) throw err("version_conflict");
    Object.assign(target, { keyId: a.keyId, wrappedKey: a.wrappedKey });
    this.emit();
  }

  vaultSaveMemory(a: Parameters<VaultBackend["saveMemory"]>[0]) {
    const current = this.vaultKeyId();
    const me = this.vaultDevices.find((d) => d.deviceId === a.deviceId);
    if (!me?.wrappedKey || me.keyId !== current || a.keyId !== current) throw err("invalid_action");
    const rev = this.vaultMemory?.rev ?? 0;
    if (a.baseRev !== rev) return { ok: false, rev };
    this.vaultMemory = { keyId: a.keyId, blob: a.blob, rev: rev + 1, updatedAt: this.store.now() };
    this.emit();
    return { ok: true, rev: rev + 1 };
  }

  vaultRemoveDevice(deviceId: string) {
    this.vaultDevices = this.vaultDevices.filter((d) => d.deviceId !== deviceId);
    this.emit();
  }

  vaultForget() {
    this.vaultMemory = null;
    this.vaultDevices = [];
    this.emit();
  }

  // ───────────── apps/api (canned) ─────────────

  api(): ApiService {
    return {
      configured: true,
      streamFeature: (feature, body, signal) => this.stream(feature, body.vars, body.promptVersion, signal),
      transcribe: async () => {
        const { ai } = this.store.scenario;
        await delay(this.store.instant ? 0 : ai.pace.transcribe);
        this.checkAi();
        return { text: ai.transcript(this.transcripts++), durationSec: 4, language: "en" };
      },
      quota: async () => ({
        period: this.billing.aiUsage.period,
        usedMicros: this.billing.aiUsage.usedMicros,
        limitMicros: this.billing.aiUsage.limitMicros,
        resetsAt: Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1),
      }),
      checkout: async () => {
        await delay(80);
        if (this.plan === "trialing" || this.plan === "active") throw err("already_subscribed");
        this.setPlan("trialing");
        if (this.store.session.onboarding === "checkout") this.store.updateProfile({ onboarding: "connect" });
        return { url: `${this.store.origin}/billing/done?session_id=cs_mock` };
      },
      portal: async () => ({ url: `${this.store.origin}/settings/billing` }),
      cancel: async () => {
        this.setPlan("none");
      },
    };
  }

  private async *stream(
    feature: StreamedAiFeature,
    vars: Record<string, unknown>,
    promptVersion: number,
    signal?: AbortSignal,
  ): AsyncGenerator<AaspEvent> {
    const model =
      feature === "triage" || feature === "nl_search"
        ? "anthropic/claude-haiku-5.5"
        : "anthropic/claude-sonnet-5.5";
    if (!this.billing.entitlement.managedAi) throw err("not_entitled");
    if (!this.store.connected) this.checkAi();
    this.aiRequests.push({ feature, vars });
    yield { event: "meta", data: { feature, model, promptVersion } };
    const { ai } = this.store.scenario;
    const pace = this.store.instant ? { start: 0, word: 0, objectWord: 0 } : ai.pace;
    const wait = (ms: number) => (this.store.instant ? Promise.resolve() : delay(ms));
    await wait(pace.start);
    if (signal?.aborted) return;
    if (this.store.aiMode === "error") {
      const e = WireError.of("provider_unavailable");
      yield { event: "error", data: e.toPayload() };
      return;
    }
    const usage = { inputTokens: 420, outputTokens: 80 };
    const ctx = { store: this.store, now: this.store.now() };
    const textOut = ai.text(feature, vars, ctx);
    if (textOut !== null) {
      const words = this.store.instant ? [textOut] : textOut.split(/(?<= )/);
      for (const w of words) {
        if (signal?.aborted) return;
        await wait(pace.word);
        yield { event: "delta", data: { text: w } };
      }
      yield { event: "done", data: { text: textOut, object: null, usage, finishReason: "stop" } };
      return;
    }
    const obj = ai.object(feature, vars, ctx);
    if (pace.objectWord > 0) {
      for (let words = STEP; ; words += STEP) {
        await wait(pace.objectWord * STEP);
        if (signal?.aborted) return;
        const part = firstWords(obj, words);
        if (part.complete) break;
        yield { event: "partial", data: { object: part.value } };
      }
    }
    yield { event: "partial", data: { object: obj } };
    yield { event: "done", data: { text: null, object: obj, usage, finishReason: "stop" } };
  }

  /** Throws what a real request would throw while the network or the provider is down. */
  private checkAi() {
    if (!this.store.connected) throw WireError.of("unreachable");
    if (this.store.aiMode === "error") throw WireError.of("provider_unavailable");
  }
}

/** Words per partial of a streamed object. */
const STEP = 3;

/** The start of a structured answer, as a model streams it: earlier fields complete, the current one cut. */
export function firstWords(value: unknown, words: number): { value: unknown; complete: boolean } {
  let left = words;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const parts = v.split(/(?<= )/);
      const taken = parts.slice(0, left);
      const cut = taken.length < parts.length;
      left = cut ? -1 : left - parts.length;
      return taken.join("");
    }
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      for (const x of v) {
        if (left <= 0) {
          left = -1;
          break;
        }
        out.push(walk(x));
      }
      return out;
    }
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        if (left <= 0) {
          left = -1;
          break;
        }
        out[k] = walk(x);
      }
      return out;
    }
    return v;
  };
  const out = walk(value);
  return { value: out, complete: left >= 0 };
}
