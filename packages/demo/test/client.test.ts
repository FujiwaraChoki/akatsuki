import { anyApi } from "convex/server";
import { describe, expect, it, vi } from "vitest";
import { DemoConvexClient } from "../src/index.ts";
import { memoryStore } from "./helpers.ts";

const { mail, me, labels, sends } = anyApi as unknown as Record<string, Record<string, never>>;
const inbox = { view: { labelKey: "sys:inbox" }, paginationOpts: { numItems: 50, cursor: null } };
type Page = { page: { _id: string }[] };

const setup = (state = "ready", extra = {}) => {
  const store = memoryStore(state, extra);
  const client = new DemoConvexClient(store);
  const list = () => (client.read(mail!.listThreads!, inbox) as Page | undefined)?.page.map((r) => r._id);
  return { store, client, list };
};
const archive = {
  clientOpId: "op-1",
  threadIds: ["ravi-portfolio"],
  action: { kind: "modify", add: [], remove: ["sys:inbox"] },
};
/** Removes the archived row, as `optimisticApply` does. */
const removeRow = (local: {
  getAllQueries: (r: never) => { args: never; value: Page }[];
  setQuery: (r: never, a: never, v: unknown) => void;
}) => {
  for (const { args, value } of local.getAllQueries(mail!.listThreads!))
    local.setQuery(mail!.listThreads!, args, {
      ...value,
      page: value.page.filter((r) => r._id !== "ravi-portfolio"),
    });
};

describe("the Convex client", () => {
  it("answers queries by function name, with a stable identity", () => {
    const { client, store } = setup();
    expect(client.read(me!.get!)).toMatchObject({ email: "sami@northlight.example.com" });
    const stop = client.watch(labels!.list!, {}, () => {});
    const before = client.read(labels!.list!);
    store.emit();
    expect(client.read(labels!.list!)).toBe(before);
    stop();
  });

  it("shows an optimistic update at once, and the result after the round trip", async () => {
    const { client, list } = setup("ready", { instant: false, latencyMs: 0 });
    const heard = vi.fn();
    client.watch(mail!.listThreads!, inbox, heard);
    expect(list()).toContain("ravi-portfolio");
    const done = client.mutation(mail!.apply!, archive, { optimisticUpdate: removeRow as never });
    expect(list()).not.toContain("ravi-portfolio");
    expect(heard).toHaveBeenCalled();
    await done;
    expect(list()).not.toContain("ravi-portfolio");
  });

  it("reports the state of a send, not its row, as `sends.status` does", async () => {
    const { client, store } = setup();
    const args = { clientSendId: "send-1" };
    expect(client.read(sends!.status!, args)).toBeNull();
    store.extras.send({
      ...args,
      clientDraftId: "draft-1",
      baseVersion: 0,
      draft: {
        accountId: store.accounts[0]!._id,
        identityEmail: "sami@northlight.example.com",
        to: [{ name: "Ravi", email: "ravi@example.com" }],
        cc: [],
        bcc: [],
        subject: "Yes",
        html: null,
        text: "Yes.",
        attachments: [],
      },
      undoSeconds: 10,
      deviceId: "phone",
    });
    expect(client.read(sends!.status!, args)).toBe("scheduled");
    const heard = vi.fn();
    client.watch(sends!.status!, args, heard);
    await client.mutation(sends!.cancel!, args);
    expect(client.read(sends!.status!, args)).toBe("cancelled");
    expect(heard).toHaveBeenCalledOnce();
  });

  it("takes the update back when the mutation fails", async () => {
    const { client, list } = setup();
    client.watch(mail!.listThreads!, inbox, () => {});
    const undo = client.mutation(
      mail!.undo!,
      { clientOpId: "a", undoClientOpId: "nothing" },
      { optimisticUpdate: removeRow as never },
    );
    expect(list()).not.toContain("ravi-portfolio");
    await expect(undo).rejects.toMatchObject({ data: { code: "not_found" } });
    expect(list()).toContain("ravi-portfolio");
  });

  it("keeps mutations waiting while offline", async () => {
    const { client, store, list } = setup("offline");
    client.watch(mail!.listThreads!, inbox, () => {});
    let settled = false;
    const done = client.mutation(mail!.apply!, archive, { optimisticUpdate: removeRow as never }).then(() => {
      settled = true;
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false);
    expect(list()).not.toContain("ravi-portfolio");
    expect(store.list({ labelKey: "sys:inbox" }).some((r) => r._id === "ravi-portfolio")).toBe(true);
    store.setConnected(true);
    await done;
    expect(store.list({ labelKey: "sys:inbox" }).some((r) => r._id === "ravi-portfolio")).toBe(false);
  });

  it("has nothing yet while loading, and nothing at all when signed out", () => {
    expect(setup("loading").list()).toBeUndefined();
    const out = setup("signedout");
    expect(out.client.read(me!.get!)).toBeNull();
    expect(out.list()).toBeUndefined();
  });
});
