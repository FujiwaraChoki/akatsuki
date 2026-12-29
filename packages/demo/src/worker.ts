// The sync worker of the demo: bodies, parts, drafts, sends, avatars and mailbox connection over the store.
// `demoWorkerClient` has the shape of the real `WorkerClient`, so either app can take it unchanged.
import {
  type Avatar,
  type DraftPut,
  type MessageBody,
  type SendRequest,
  WireError,
  type WorkerClient,
} from "@akatsuki/wire";
import type { MailAccountView } from "@akatsuki/wire/convex";
import { demoResponse } from "./fetch.ts";
import type { MockStore } from "./store.ts";
import { base64Bytes } from "./text.ts";
import type { AccountId, MessageMeta } from "./types.ts";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Adds query parameters to a URL that may already have some, a fragment, or a custom scheme. */
export function withParams(url: string, params: Record<string, string>): string {
  const [base = "", fragment] = url.split("#", 2);
  const query = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  return `${base}${base.includes("?") ? "&" : "?"}${query}${fragment === undefined ? "" : `#${fragment}`}`;
}

export interface DemoWorker {
  threadBodies(threadId: string, signal?: AbortSignal): AsyncGenerator<MessageBody>;
  getMessage(messageId: string): Promise<MessageBody>;
  /** The bytes of an attachment or inline part. */
  part(messageId: string, partId: string): { filename: string; mimeType: string; base64: string };
  partUrl(messageId: string, partId: string): string;
  /** The URL the "provider" sends the browser back to. */
  connectUrl(
    provider: "google" | "microsoft",
    body: { returnTo: string; accountId?: string; extraScopes?: readonly string[] },
  ): string;
  connectComplete(grant: string): { accountId: AccountId; reconnected: boolean };
  connectImap(body: { email: string; password: string }): Promise<AccountId>;
  avatars(emails: string[]): Promise<Record<string, Avatar | null>>;
}

export function createDemoWorker(store: MockStore): DemoWorker {
  const { scenario } = store;
  const online = () => {
    if (!store.connected) throw WireError.of("unreachable");
  };
  const body = (m: MessageMeta, remoteImages: boolean): MessageBody => {
    const sent = store.sentBodies.get(m._id);
    if (!sent) return scenario.body(m, { remoteImages });
    return {
      messageId: m._id,
      providerMessageId: m.providerMessageId,
      sanitizerVersion: 1,
      html: sent.html,
      text: sent.text,
      quoted: { htmlStart: null, textStart: null },
      attachments: [],
      remoteImageCount: 0,
      trackersRemoved: 0,
      headers: { to: m.to, cc: m.cc, replyTo: m.replyTo, listUnsubscribe: null, auth: null },
    };
  };
  return {
    async *threadBodies(threadId, signal) {
      const t = store.thread(threadId);
      if (!t) throw WireError.of("not_found");
      // Offline, what is in the inbox is on the device and the rest is not.
      if (!store.connected && !t.thread.labelKeys.includes("sys:inbox")) online();
      await wait(40);
      for (const m of [...t.messages].reverse()) {
        if (signal?.aborted) return;
        yield body(m, !t.thread.isBulk ? m === t.messages[t.messages.length - 1] : true);
      }
    },
    async getMessage(messageId) {
      const m = store.extras.messageById(messageId);
      if (!m) throw WireError.of("not_found");
      if (!store.connected && !m.labelKeys.includes("sys:inbox")) online();
      return body(m, false);
    },
    part(messageId, partId) {
      online();
      return scenario.part(messageId, partId);
    },
    partUrl(messageId, partId) {
      online();
      const p = scenario.part(messageId, partId);
      return `data:${p.mimeType};base64,${p.base64}`;
    },
    connectUrl(provider, b) {
      online();
      // Like the worker's callback: the account is created when the starter redeems the grant (D-395). The
      // handle names the provider so it survives the full-page navigation back from the "provider".
      const grant =
        b.extraScopes?.includes("contact_photos") && b.accountId
          ? `mock-grant-photos-${b.accountId}`
          : `mock-grant-${provider}`;
      return withParams(b.returnTo, { status: "pending", grant });
    },
    connectComplete(grant) {
      const photos = "mock-grant-photos-";
      if (grant.startsWith(photos)) {
        // Incremental consent for contact photos (D-140): the account keeps its id and records the scopes.
        const id = grant.slice(photos.length);
        const provider = store.account(id)?.provider;
        const scopes = provider === "graph" ? ["contacts"] : ["contacts", "other_contacts"];
        store.patchAccount(id, { grantedScopes: scopes as MailAccountView["grantedScopes"] });
        return { accountId: id as AccountId, reconnected: true };
      }
      if (grant !== "mock-grant-google" && grant !== "mock-grant-microsoft") throw WireError.of("not_found");
      const google = grant === "mock-grant-google";
      const id = store.connect(
        google ? "gmail" : "imap",
        google ? scenario.connectAs.google : scenario.connectAs.microsoft,
      );
      return { accountId: id, reconnected: false };
    },
    async connectImap(b) {
      await wait(200);
      online();
      if (b.password === "wrong") throw WireError.of("imap_auth_failed");
      return store.connect("imap", b.email);
    },
    async avatars(emails) {
      await wait(20);
      return scenario.avatars(emails, store.me()?.profile.prefs.contactPhotos === true);
    },
  };
}

/** The real `WorkerClient` contract over the demo. Bytes come back in a `Response`-like object. */
export function demoWorkerClient(store: MockStore): WorkerClient {
  const w = createDemoWorker(store);
  const x = store.extras;
  const online = async (ms: number) => {
    await wait(ms);
    if (!store.connected) throw WireError.of("unreachable");
  };
  return {
    connectStart: async (provider, body) => ({ authorizeUrl: w.connectUrl(provider, body) }),
    connectComplete: async (body) => w.connectComplete(body.grant),
    connectImap: async (body) => ({ accountId: await w.connectImap(body) }),
    discoverImap: async (email) => {
      await online(120);
      const domain = email.split("@")[1]?.trim().toLowerCase();
      if (!domain) throw WireError.of("not_found");
      return {
        imap: { host: `imap.${domain}`, port: 993, tls: "implicit" },
        smtp: { host: `smtp.${domain}`, port: 465, tls: "implicit" },
        username: email.trim(),
        source: "well_known",
        appPasswordRequired: false,
      };
    },
    syncAccount: () => online(200),
    getMessage: (messageId) => w.getMessage(messageId),
    getRawMessage: async () => {
      throw WireError.of("invalid_argument");
    },
    threadBodies: (threadId, o) => w.threadBodies(threadId, o?.signal),
    async *prefetch(messageIds, o) {
      for (const id of messageIds) {
        if (o?.signal?.aborted) return;
        const m = x.messageById(id);
        if (m) yield await w.getMessage(id);
      }
    },
    getPart: async (messageId, partId) => {
      await online(60);
      const p = w.part(messageId, partId);
      return demoResponse([base64Bytes(p.base64)], { contentType: p.mimeType });
    },
    createLink: async (messageId, partId) => {
      await online(60);
      return { url: w.partUrl(messageId, partId), expiresAt: store.now() + 300_000 };
    },
    upload: async (file, filename) => {
      await online(200);
      const size = file.size ?? 0;
      if (size > 25 * 1024 * 1024) throw WireError.of("payload_too_large");
      return { uploadId: `upl-${filename}-${size}`, size, sha256: "0".repeat(64) };
    },
    putDraft: async (clientDraftId, body: DraftPut) => {
      await online(30);
      return x.putDraft(clientDraftId, body);
    },
    adoptDraft: async (clientDraftId, messageId) => {
      await online(30);
      return x.adoptDraft(clientDraftId, messageId);
    },
    deleteDraft: async (clientDraftId) => {
      x.discardDraft(clientDraftId);
    },
    send: async (body: SendRequest) => {
      await online(40);
      return x.send(body);
    },
    search: async (q) => {
      await online(250);
      const rows = store.search(q.q, store.now(), q.accountId).rows;
      return { threadIds: rows.map((r) => r._id), nextCursor: null };
    },
    avatars: async (body) => ({ avatars: await w.avatars(body.emails) }),
  };
}
