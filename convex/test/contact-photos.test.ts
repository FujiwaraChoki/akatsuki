// Sender avatars (D-140): the opt-in `prefs.contactPhotos` and the extra OAuth scopes each mail account granted.
// The worker writes `grantedScopes` from the provider's token response through `worker.createAccount` (a reauth
// with incremental consent replaces them); clients see them on their account rows; `worker.userContext` hands the
// pref and the scopes to the worker, which only looks up photos when both allow it.
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  asUser,
  asWorker,
  connectGmail,
  entitledUser,
  GMAIL_CAPS,
  makeTest,
  setEnv,
  type T,
} from "./setup.helpers";

const sealed = {
  kind: "oauth" as const,
  keyId: "k1",
  nonce: new Uint8Array(24).buffer as ArrayBuffer,
  ciphertext: new Uint8Array([4, 5, 6]).buffer as ArrayBuffer,
};

type Scope = "contacts" | "other_contacts" | "directory";

/** A reconnect of the same Gmail mailbox, as the worker sends it after (incremental) consent. */
function reauth(t: T, userId: string, accountId: Id<"mailAccounts">, grantedScopes?: Scope[]) {
  const email = `${userId}@gmail.com`;
  return asWorker(t).mutation(api.worker.createAccount, {
    userId,
    provider: "gmail",
    providerAccountId: email,
    email,
    caps: GMAIL_CAPS,
    identities: [{ email, isDefault: true }],
    secret: sealed,
    reauthAccountId: accountId,
    ...(grantedScopes && { grantedScopes }),
  });
}

const context = (t: T, userId: string) => asWorker(t).query(api.worker.userContext, { userId });

describe("contact photos (D-140)", () => {
  beforeEach(() => setEnv());

  it("the pref is off until the user turns it on, and only the owner can change it", async () => {
    const t = makeTest();
    await entitledUser(t, "alice");
    await entitledUser(t, "bob");
    const me = await asUser(t, "alice").query(api.me.get, {});
    expect(me?.profile.prefs.contactPhotos).toBeUndefined();
    expect((await context(t, "alice")).prefs.contactPhotos).toBe(false);

    await asUser(t, "alice").mutation(api.me.updatePrefs, { patch: { contactPhotos: true } });
    expect((await asUser(t, "alice").query(api.me.get, {}))?.profile.prefs.contactPhotos).toBe(true);
    expect((await context(t, "alice")).prefs.contactPhotos).toBe(true);
    // Other prefs are untouched by the patch, and Bob's pref is his own.
    expect((await asUser(t, "alice").query(api.me.get, {}))?.profile.prefs.remoteImages).toBe("block");
    expect((await context(t, "bob")).prefs.contactPhotos).toBe(false);

    await asUser(t, "alice").mutation(api.me.updatePrefs, { patch: { contactPhotos: false } });
    expect((await context(t, "alice")).prefs.contactPhotos).toBe(false);
  });

  it("rejects a non-boolean pref and an unknown scope", async () => {
    const t = makeTest();
    await entitledUser(t, "alice");
    const { accountId } = await connectGmail(t, "alice");
    await expect(
      asUser(t, "alice").mutation(api.me.updatePrefs, {
        // @ts-expect-error not a boolean
        patch: { contactPhotos: "yes" },
      }),
    ).rejects.toThrow();
    await expect(
      // @ts-expect-error not a granted scope
      reauth(t, "alice", accountId, ["gmail.readonly"]),
    ).rejects.toThrow();
  });

  it("records the scopes a grant lists; a later grant replaces them", async () => {
    const t = makeTest();
    await entitledUser(t, "alice");
    const { accountId } = await connectGmail(t, "alice");
    const row = async () =>
      (await asUser(t, "alice").query(api.accounts.list, {})).find((a) => a._id === accountId);

    // A first sign-in is mail-only.
    expect((await row())?.grantedScopes).toBeUndefined();
    expect((await context(t, "alice")).grantedScopes).toEqual([]);

    // Incremental consent: duplicates collapse, the order is stable.
    const r = await reauth(t, "alice", accountId, ["other_contacts", "contacts", "contacts"]);
    expect(r).toEqual({ accountId, reconnected: true });
    expect((await row())?.grantedScopes).toEqual(["contacts", "other_contacts"]);
    expect((await context(t, "alice")).grantedScopes).toEqual([
      { accountId, scopes: ["contacts", "other_contacts"] },
    ]);

    // A reconnect whose token lists no extra scope drops them (the old grant is gone).
    await reauth(t, "alice", accountId, []);
    expect((await row())?.grantedScopes).toBeUndefined();
    await reauth(t, "alice", accountId, ["contacts"]);
    await reauth(t, "alice", accountId);
    expect((await row())?.grantedScopes).toBeUndefined();
  });

  it("only the worker writes scopes, and the context leaves out removed accounts", async () => {
    const t = makeTest();
    await entitledUser(t, "alice");
    const { accountId } = await connectGmail(t, "alice");
    await reauth(t, "alice", accountId, ["contacts"]);
    // A user cannot call the worker function.
    await expect(
      asUser(t, "alice").mutation(api.worker.createAccount, {
        userId: "alice",
        provider: "gmail",
        providerAccountId: "alice@gmail.com",
        email: "alice@gmail.com",
        caps: GMAIL_CAPS,
        identities: [],
        secret: sealed,
        grantedScopes: ["directory"],
      }),
    ).rejects.toThrow();
    await asUser(t, "alice").mutation(api.accounts.remove, { accountId });
    const c = await context(t, "alice");
    expect(c.accountIds).toEqual([]);
    expect(c.grantedScopes).toEqual([]);
  });
});
