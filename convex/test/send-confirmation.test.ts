import { beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import { asWorker, connectGmail, entitledUser, makeTest, setEnv, WORKER_ID } from "./setup.helpers";

async function claimSend() {
  const t = makeTest();
  const userId = "sender";
  await entitledUser(t, userId);
  const { accountId } = await connectGmail(t, userId);
  const worker = asWorker(t);
  const draft = await worker.mutation(api.worker.recordDraft, {
    userId,
    accountId,
    clientDraftId: "draft-test",
    baseVersion: 0,
    providerDraftId: "d1",
    providerMessageId: "pm-draft",
    rfcMessageId: "message@example.com",
    subject: "Proposal",
    to: [{ email: "recipient@example.com" }],
    cc: [],
    bcc: [],
  });
  if ("conflict" in draft) throw new Error("Unexpected draft conflict.");
  const { sendId } = await worker.mutation(api.worker.scheduleSend, {
    userId,
    accountId,
    clientSendId: "send-test",
    draftId: draft.draftId,
    kind: "undo",
    sendAt: Date.now(),
    preview: { subject: "Proposal", to: [{ email: "recipient@example.com" }] },
  });
  const lease = { accountId, workerId: WORKER_ID };
  const claim = async () => {
    const [entry] = await worker.mutation(api.worker.claimOps, { ...lease, limit: 1, leaseMs: 60_000 });
    if (entry?.op.payload.kind !== "send") throw new Error("Expected a send op.");
    return entry.op;
  };
  const opId = (await claim())._id;
  const start = () => worker.mutation(api.worker.markSendStarted, { opId, workerId: WORKER_ID });
  const rows = () =>
    t.run(async (ctx) => ({
      op: await ctx.db.get(opId),
      send: await ctx.db.get(sendId),
      draft: await ctx.db.get(draft.draftId),
    }));
  return { t, worker, opId, lease, claim, start, rows };
}

describe("send confirmation", () => {
  beforeEach(() => setEnv());

  it.each([
    { outcome: "moot" as const },
    { outcome: "moot" as const, sentProviderMessageId: "unexpected" },
    { outcome: "applied" as const },
    { outcome: "applied" as const, sentProviderMessageId: " " },
  ])("leaves an unconfirmed send for manual resolution on %o", async (result) => {
    const { worker, opId, lease, rows } = await claimSend();
    await worker.mutation(api.worker.completeOps, { ...lease, results: [{ opId, ok: true, ...result }] });
    expect(await rows()).toMatchObject({
      op: { state: "unknown", lastError: { code: "send_unconfirmed" } },
      send: { state: "unknown", error: { code: "send_unconfirmed" } },
      draft: { state: "editing" },
    });
  });

  it("accepts a Sent lookup with a message ID without requiring another submission", async () => {
    const { worker, opId, lease, rows } = await claimSend();
    await worker.mutation(api.worker.completeOps, {
      ...lease,
      results: [{ opId, ok: true, outcome: "applied", sentProviderMessageId: "pm1" }],
    });
    expect(await rows()).toMatchObject({
      op: { state: "done" },
      send: { state: "sent", sentProviderMessageId: "pm1" },
      draft: { state: "sent" },
    });
  });

  it("allows a new submission after a definite rejection, once per lease", async () => {
    const { t, worker, opId, lease, start, claim, rows } = await claimSend();
    await start();
    await expect(start()).rejects.toThrow(/lease_lost/);
    await worker.mutation(api.worker.completeOps, {
      ...lease,
      results: [
        {
          opId,
          ok: false,
          error: { code: "provider_transient", message: "Not connected", retryable: true },
          countAttempt: true,
        },
      ],
    });
    expect((await rows()).op?.sendStartedAt).toBeUndefined();
    await t.run((ctx) => ctx.db.patch(opId, { availableAt: Date.now() }));
    expect((await claim()).verifyOnly).toBe(false);
    await start();
  });

  it("only verifies after a worker panic during submission", async () => {
    const { t, worker, opId, lease, start, claim, rows } = await claimSend();
    await start();
    const startedAt = (await rows()).op?.sendStartedAt;
    await worker.mutation(api.worker.completeOps, {
      ...lease,
      results: [
        {
          opId,
          ok: false,
          error: { code: "internal", message: "Processing failed.", retryable: true },
          countAttempt: true,
        },
      ],
    });
    expect((await rows()).op?.state).toBe("inflight");
    await t.run((ctx) => ctx.db.patch(opId, { leaseExpiresAt: Date.now() - 1 }));
    await t.mutation(internal.ops.reapLeases, {});
    expect((await claim()).verifyOnly).toBe(true);
    await worker.mutation(api.worker.completeOps, {
      ...lease,
      results: [
        {
          opId,
          ok: false,
          error: { code: "send_unconfirmed", message: "No Sent copy yet.", retryable: true },
          countAttempt: false,
          retryAfterMs: 30_000,
        },
      ],
    });
    expect((await rows()).op).toMatchObject({ state: "queued", verifyOnly: true, sendStartedAt: startedAt });
  });

  it("rejects a start when the account lease expired before the op lease", async () => {
    const { t, lease, start, rows } = await claimSend();
    await t.run(async (ctx) => {
      const state = await ctx.db
        .query("syncState")
        .withIndex("by_account", (q) => q.eq("accountId", lease.accountId))
        .unique();
      if (!state) throw new Error("Missing account lease.");
      await ctx.db.patch(state._id, { leaseExpiresAt: Date.now() - 1 });
    });
    await expect(start()).rejects.toThrow(/lease_lost/);
    expect((await rows()).op?.sendStartedAt).toBeUndefined();
  });

  it("never starts a fresh submission under an expired or verification-only lease", async () => {
    const { t, worker, opId, lease, start, claim, rows } = await claimSend();
    await t.run((ctx) => ctx.db.patch(opId, { leaseExpiresAt: Date.now() - 1 }));
    await expect(start()).rejects.toThrow(/lease_lost/);
    await t.mutation(internal.ops.reapLeases, {});
    expect((await claim()).verifyOnly).toBe(false);
    await start();
    await t.run((ctx) => ctx.db.patch(opId, { leaseExpiresAt: Date.now() - 1 }));
    await t.mutation(internal.ops.reapLeases, {});
    expect((await claim()).verifyOnly).toBe(true);
    await expect(start()).rejects.toThrow(/lease_lost/);
    await worker.mutation(api.worker.completeOps, {
      ...lease,
      results: [
        {
          opId,
          ok: false,
          error: { code: "send_unconfirmed", message: "Could not confirm.", retryable: false },
          countAttempt: true,
        },
      ],
    });
    expect(await rows()).toMatchObject({
      op: { state: "unknown" },
      send: { state: "unknown" },
      draft: { state: "editing" },
    });
  });
});
