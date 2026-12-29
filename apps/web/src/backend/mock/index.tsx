// The mock backend: the same `Backend` contract as `../convex.tsx`, over `MockStore`. Used by Vitest, by the
// Playwright smoke tests (`vite build --mode mock`) and for offline demos. Never part of a production build
// (`__AKATSUKI_MOCK__` is false there, so the import in main.tsx is tree-shaken away).
import {
  base64Bytes,
  createDemoWorker,
  mutations as demoMutations,
  queries as demoQueries,
  type MockOptions,
  MockStore,
  type MutationName,
} from "@akatsuki/demo/classic";
import { waitForSendOutcome } from "@akatsuki/mail-model";
import { useMemo, useState, useSyncExternalStore } from "react";
import { wipeLocalData } from "../../lib/kv.ts";
import type {
  AccountId,
  Backend,
  ListResult,
  ListViewArgs,
  Mutations,
  SearchArgs,
  SearchResult,
  ThreadId,
} from "../types.ts";

export { DEMO_OTP, MockStore } from "@akatsuki/demo/classic";

const PAGE = 50;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createMockBackend(
  opts: MockOptions & { store?: MockStore } = {},
): Backend & { store: MockStore } {
  const store = opts.store ?? new MockStore(opts);
  const x = store.extras;
  const worker = createDemoWorker(store);
  const useVersion = () => useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);

  function useList(compute: () => import("../types.ts").ThreadRow[], key: string): ListResult {
    const version = useVersion();
    const [limit, setLimit] = useState({ key, n: PAGE });
    const n = limit.key === key ? limit.n : PAGE;
    // biome-ignore lint/correctness/useExhaustiveDependencies: version is the store's change signal
    const all = useMemo(compute, [key, version]);
    return {
      rows: store.loading ? [] : all.slice(0, n),
      status: store.loading ? "loading" : n >= all.length ? "done" : "more",
      loadMore: (more) => setLimit({ key, n: n + more }),
    };
  }

  const run =
    <N extends MutationName>(name: N) =>
    async (args: Parameters<(typeof demoMutations)[N]>[1]) =>
      demoMutations[name](store, args as never) as ReturnType<(typeof demoMutations)[N]>;
  const mutations: Mutations = {
    apply: run("mail:apply"),
    undo: run("mail:undo"),
    snooze: run("mail:snooze"),
    unsnooze: run("mail:unsnooze"),
    setReminder: run("mail:setReminder"),
    bootstrap: run("me:bootstrap"),
    updatePrefs: run("me:updatePrefs"),
    updateProfile: run("me:updateProfile"),
    ackFailure: run("ops:ackFailure"),
    retryOp: run("ops:retry"),
    setSenderPref: run("senderPrefs:set"),
    registerDevice: run("devices:register"),
    cancelReminder: run("mail:cancelReminder"),
    discardDraft: run("drafts:discard"),
    cancelSend: run("sends:cancel"),
    rescheduleSend: run("sends:reschedule"),
    resolveUnknownSend: run("sends:resolveUnknown"),
    saveSplit: run("splits:save"),
    removeSplit: run("splits:remove"),
    reorderSplits: run("splits:reorder"),
    saveRule: run("rules:save"),
    removeRule: run("rules:remove"),
    saveSnippet: run("snippets:save"),
    removeSnippet: run("snippets:remove"),
    createLabel: run("labels:create"),
    renameLabel: run("labels:rename"),
    removeLabel: run("labels:remove"),
    markSnippetUsed: run("snippets:markUsed"),
    updateIdentity: run("identities:update"),
    updateAccount: run("accounts:update"),
    setBackfillHorizon: run("accounts:setBackfillHorizon"),
    removeAccount: run("accounts:remove"),
    saveAiSettings: run("ai:saveSettings"),
    removeDevice: run("devices:remove"),
    deleteAccount: run("me:deleteAccount"),
    claimTriage: run("ai:claimTriage"),
    vaultEnroll: run("vault:enroll"),
    vaultApprove: run("vault:approve"),
    vaultSaveMemory: run("vault:saveMemory"),
    vaultRemoveDevice: run("vault:removeDevice"),
    vaultForget: () => run("vault:forget")({}),
    setTriage: run("ai:setTriage"),
  };

  const backend: Backend & { store: MockStore } = {
    kind: "mock",
    store,
    Provider: ({ children }) => children,
    loginProviders: ["google", "microsoft"],
    auth: {
      sendMagicLink: async () => {
        await delay(150);
      },
      sendOtp: async () => {
        await delay(150);
      },
      verifyOtp: async (email, otp) => {
        await delay(100);
        store.verifyOtp(email, otp);
      },
      signInSocial: async () => {
        store.signIn(store.scenario.user.email);
      },
      signOut: async () => {
        store.signOut();
        await wipeLocalData();
      },
      listSessions: async () => x.sessions,
      revokeSession: async (token) => {
        x.sessions = x.sessions.filter((s) => s.token !== token);
        store.emit();
      },
    },
    worker: {
      threadBodies: (threadId, signal) => worker.threadBodies(threadId, signal),
      getMessage: (messageId) => worker.getMessage(messageId),
      async getPartBlob(messageId, partId) {
        const part = worker.part(messageId, partId);
        return new Blob([base64Bytes(part.base64)], { type: part.mimeType });
      },
      createLink: async (messageId, partId) => worker.partUrl(messageId, partId),
      connectStart: async (provider, body) =>
        worker.connectUrl(provider, {
          ...body,
          returnTo: new URL(body.returnTo, window.location.origin).toString(),
        }),
      connectComplete: async (grant) => worker.connectComplete(grant),
      connectImap: (body) => worker.connectImap(body),
      async discoverImap(email) {
        const { discoverImap } = await import("../../onboarding/imapDiscovery.ts");
        // Stands in for the worker's GET /v1/connect/imap/discover (D-396) with one known provider.
        const known = email.trim().toLowerCase().endsWith("@fastmail.com")
          ? async () => ({
              imap: { host: "imap.fastmail.com", port: 993, tls: "implicit" },
              smtp: { host: "smtp.fastmail.com", port: 465, tls: "implicit" },
              username: email.trim(),
              source: "well_known",
              appPasswordRequired: true,
            })
          : null;
        return discoverImap(email, known);
      },
      async search(accountId: AccountId, q: string) {
        return store.search(q, store.now(), accountId).rows.map((r) => r._id);
      },
      async syncAccount() {},
      async upload(file, filename) {
        await delay(60);
        if (file.size > 25 * 1024 * 1024)
          throw Object.assign(new Error("payload_too_large"), { code: "payload_too_large" });
        return { uploadId: `upl-${filename}-${file.size}`, size: file.size, sha256: "0".repeat(64) };
      },
      async putDraft(clientDraftId, body) {
        await delay(30);
        return x.putDraft(clientDraftId, body);
      },
      async adoptDraft(clientDraftId, messageId) {
        await delay(30);
        return x.adoptDraft(clientDraftId, messageId);
      },
      async deleteDraft(clientDraftId) {
        x.discardDraft(clientDraftId);
      },
      async send(body) {
        await delay(40);
        return x.send(body);
      },
      avatars: (emails) => worker.avatars(emails),
    },
    api: x.api(),
    async fetchThread(threadId) {
      return store.thread(threadId);
    },
    async fetchDraft(clientDraftId) {
      return x.drafts.get(clientDraftId)?.meta ?? null;
    },
    sendOutcome(clientSendId) {
      return waitForSendOutcome({
        localQueryResult: () => x.sends.find((s) => s.clientSendId === clientSendId)?.state,
        onUpdate: store.subscribe,
      });
    },
    useAuthState() {
      useVersion();
      const me = store.me();
      return me
        ? { status: "signed_in", user: { id: me.userId, email: me.email, name: me.name } }
        : { status: "signed_out" };
    },
    useMe() {
      useVersion();
      return store.me();
    },
    useAccounts() {
      useVersion();
      return store.loading ? undefined : store.accounts;
    },
    useLabels() {
      useVersion();
      return store.loading ? undefined : store.labels;
    },
    useSplits() {
      useVersion();
      return store.loading ? undefined : store.splits;
    },
    useThreadList(view: ListViewArgs | null) {
      const key = view ? JSON.stringify(view) : "none";
      return useList(() => (view ? store.list(view) : []), key);
    },
    useThreadRows(ids: readonly ThreadId[]) {
      useVersion();
      if (store.loading) return undefined;
      return ids.flatMap((id) => {
        const t = store.threads.get(id);
        return t ? [store.view(t.row)] : [];
      });
    },
    useThread(threadId) {
      useVersion();
      return threadId ? (store.loading ? undefined : store.thread(threadId)) : null;
    },
    useHome(args) {
      const version = useVersion();
      // biome-ignore lint/correctness/useExhaustiveDependencies: version is the store's change signal
      return useMemo(
        () => (args && !store.loading ? store.home(args.dayStart, args.accountId) : undefined),
        [args?.dayStart, args?.accountId, version],
      );
    },
    useUnreadCounts(keys, accountId) {
      useVersion();
      return store.loading ? undefined : store.unreadCounts(keys, accountId);
    },
    useSearch(args: SearchArgs | null): SearchResult {
      const key = args ? JSON.stringify(args) : "none";
      const version = useVersion();
      // biome-ignore lint/correctness/useExhaustiveDependencies: version is the store's change signal
      const result = useMemo(
        () => (args ? store.search(args.q, args.nowAt, args.accountId) : { rows: [], unsupported: [] }),
        [key, version],
      );
      const list = useList(() => result.rows, key);
      return { ...list, unsupported: result.unsupported };
    },
    useTimers(kind) {
      useVersion();
      return store.loading ? undefined : store.timers.filter((t) => t.kind === kind);
    },
    useOpFailures() {
      useVersion();
      return store.loading ? undefined : store.failures;
    },
    useSenderPref(sender) {
      useVersion();
      if (!sender) return null;
      return demoQueries["senderPrefs:get"](store, { sender });
    },
    useContacts(q) {
      useVersion();
      if (q === null) return undefined;
      return store.contacts(q);
    },
    useMutations: () => mutations,
    useConnected() {
      useVersion();
      return store.connected;
    },
    useIdentities(accountId) {
      useVersion();
      return store.loading
        ? undefined
        : accountId
          ? x.identities.filter((i) => i.accountId === accountId)
          : x.identities;
    },
    useSnippets() {
      useVersion();
      return store.loading ? undefined : x.snippets;
    },
    useRules() {
      useVersion();
      return store.loading ? undefined : x.rules;
    },
    useDevices() {
      useVersion();
      return store.loading ? undefined : x.devices;
    },
    useAiSettings() {
      useVersion();
      return store.loading ? undefined : x.aiSettings;
    },
    useVaultState(deviceId) {
      const version = useVersion();
      // biome-ignore lint/correctness/useExhaustiveDependencies: version is the store's change signal
      return useMemo(() => x.vaultState(deviceId), [deviceId, version]);
    },
    useCorrespondents(emails) {
      const version = useVersion();
      const key = emails ? emails.join(",") : null;
      // biome-ignore lint/correctness/useExhaustiveDependencies: version is the store's change signal
      return useMemo(() => {
        if (key === null) return undefined;
        return store.correspondents(key.split(","));
      }, [key, version]);
    },
    useBilling() {
      useVersion();
      return store.loading ? undefined : x.billing;
    },
    useSends(states) {
      useVersion();
      return store.loading
        ? undefined
        : x.sends.filter((s) => (states ? (states as string[]).includes(s.state) : s.state !== "cancelled"));
    },
    useDrafts() {
      useVersion();
      return store.loading
        ? undefined
        : [...x.drafts.values()]
            .map((d) => d.meta)
            // Like `drafts.list` on the server: a scheduled message is still a draft at the provider.
            .filter((d) => d.state === "editing" || d.state === "scheduled")
            .sort((a, b) => b.updatedAt - a.updatedAt);
    },
    useReadReceipt(messageId) {
      useVersion();
      return messageId ? null : null;
    },
    useSenderPrefFull(sender) {
      useVersion();
      if (!sender) return null;
      return demoQueries["senderPrefs:get"](store, { sender });
    },
  };
  return backend;
}
