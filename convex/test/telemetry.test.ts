// Volatile sync telemetry (progress, lastSyncAt, syncPhase, oldestSyncedAt) is stored on syncState
// so mailAccounts is only patched on actual status/statusDetail transitions, while accounts.list
// merges the latest telemetry seamlessly into MailAccountView.
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import { asUser, asWorker, connectGmail, entitledUser, makeTest, setEnv, WORKER_ID } from "./setup.helpers";

describe("account telemetry isolation", () => {
  beforeEach(() => setEnv());

  it("writes telemetry to syncState without patching mailAccounts, and merges it in accounts.list", async () => {
    const t = makeTest();
    await entitledUser(t, "alice");
    const { accountId } = await connectGmail(t, "alice");
    const worker = asWorker(t);
    const alice = asUser(t, "alice");

    const beforeDoc = await t.run((ctx) => ctx.db.get(accountId));
    expect(beforeDoc?.syncPhase).toBe("baseline");
    expect(beforeDoc?.progress).toEqual({ threadsDone: 0 });
    expect(beforeDoc?.lastSyncAt).toBeUndefined();

    // Telemetry-only status update: syncState gets it, mailAccounts is untouched.
    await worker.mutation(api.worker.setAccountStatus, {
      accountId,
      workerId: WORKER_ID,
      syncPhase: "window",
      progress: { threadsDone: 42, threadsEstimated: 100 },
      oldestSyncedAt: 1_700_000_000_000,
      lastSyncAt: 1_760_000_000_000,
    });

    const afterTelemetryDoc = await t.run((ctx) => ctx.db.get(accountId));
    expect(afterTelemetryDoc).toEqual(beforeDoc);

    const [view] = await alice.query(api.accounts.list, {});
    expect(view).toMatchObject({
      _id: accountId,
      status: "connecting",
      syncPhase: "window",
      progress: { threadsDone: 42, threadsEstimated: 100 },
      oldestSyncedAt: 1_700_000_000_000,
      lastSyncAt: 1_760_000_000_000,
    });

    // Cursor phase update also writes to syncState and appears in accounts.list.
    await worker.mutation(api.worker.setCursor, {
      accountId,
      workerId: WORKER_ID,
      cursor: { kind: "phase", syncPhase: "complete" },
    });
    const [afterCursorView] = await alice.query(api.accounts.list, {});
    expect(afterCursorView?.syncPhase).toBe("complete");
    expect(await t.run((ctx) => ctx.db.get(accountId))).toEqual(beforeDoc);

    // Real status transition patches mailAccounts and shows up in accounts.list.
    await worker.mutation(api.worker.setAccountStatus, {
      accountId,
      workerId: WORKER_ID,
      status: "live",
    });
    const liveDoc = await t.run((ctx) => ctx.db.get(accountId));
    expect(liveDoc?.status).toBe("live");
    const [liveView] = await alice.query(api.accounts.list, {});
    expect(liveView?.status).toBe("live");
    expect(liveView?.syncPhase).toBe("complete");

    // claimAccount still returns the exact backwards-compatible SyncStateDoc shape (no extra fields).
    const reclaimed = await worker.mutation(api.worker.claimAccount, {
      accountId,
      workerId: WORKER_ID,
      leaseMs: 60_000,
    });
    expect(reclaimed.ok).toBe(true);
    if (reclaimed.ok) {
      expect("syncPhase" in reclaimed.syncState).toBe(false);
      expect("progress" in reclaimed.syncState).toBe(false);
      expect("lastSyncAt" in reclaimed.syncState).toBe(false);
      expect("oldestSyncedAt" in reclaimed.syncState).toBe(false);
      expect("reauthReminderFnId" in reclaimed.syncState).toBe(false);
    }
  });
});
