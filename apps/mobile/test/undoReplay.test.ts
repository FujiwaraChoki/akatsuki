// Undo of one gesture over two mailboxes: one `mail.undo` per account, and Convex replays the optimistic update of
// the one still under way on top of every result that arrives. Each replay must put the same rows back.
import { DemoConvexClient } from "@akatsuki/demo";
import { actionsFor, applyContextFor, type ThreadAction } from "@akatsuki/mail-model";
import { applyOptimisticUpdate } from "@akatsuki/mail-model/optimistic";
import { anyApi } from "convex/server";
import { describe, expect, it } from "vitest";
import { memoryStore } from "../../../packages/demo/test/helpers.ts";
import { forgetUndo, rememberForUndo, undoOptimisticUpdate } from "../src/vm/undoOptimistic.ts";

const mail = anyApi.mail as unknown as Record<string, never>;
const inbox = { view: { labelKey: "sys:inbox" }, paginationOpts: { numItems: 200, cursor: null } };
const LETTERS = [
  "margins-41",
  "typereport-12",
  "practice-pricing",
  "daybreak-wed",
  "onfoot-december",
  "kitchen-eve",
];

function setup() {
  const store = memoryStore("ready", { instant: false, latencyMs: 0 });
  const client = new DemoConvexClient(store);
  const labelsOf = (id: string) => store.labels.filter((l) => l.accountId === id);
  const providerOf = (id: string) => store.accounts.find((a) => a._id === id)!.provider;
  const contextFor = (id: string) =>
    applyContextFor(
      providerOf(id),
      labelsOf(id)
        .filter((l) => l.exclusive)
        .map((l) => l._id),
    );
  const apply = applyOptimisticUpdate({ contextFor });
  const undo = undoOptimisticUpdate({ contextFor, isFolderAccount: (id) => providerOf(id) !== "gmail" });
  const shown = () => {
    const page = (client.read(mail.listThreads!, inbox) as { page: { _id: string }[] }).page;
    return LETTERS.filter((id) => page.some((r) => r._id === id)).length;
  };
  const seen: number[] = [];
  client.watch(mail.listThreads!, inbox, () => seen.push(shown()));
  const byAccount = new Map<string, string[]>();
  for (const id of LETTERS) {
    const account = store.threads.get(id)!.row.accountId as string;
    byAccount.set(account, [...(byAccount.get(account) ?? []), id]);
  }
  /** As state/actions does: one operation per mailbox. */
  const archive = async () => {
    await Promise.all(
      [...byAccount].map(([account, threadIds]) => {
        const action: ThreadAction = actionsFor(
          { provider: providerOf(account) },
          labelsOf(account),
        ).archive();
        return client.mutation(
          mail.apply!,
          { clientOpId: `do-${account}`, threadIds, action },
          {
            optimisticUpdate: ((local: never, args: never) => {
              rememberForUndo(local, `do-${account}`, threadIds, action);
              apply(local, args);
            }) as never,
          },
        );
      }),
    );
  };
  const takeBack = () =>
    [...byAccount.keys()].map((account) =>
      client
        .mutation(
          mail.undo!,
          { clientOpId: `undo-${account}`, undoClientOpId: `do-${account}` },
          {
            optimisticUpdate: undo as never,
          },
        )
        .finally(() => forgetUndo(`do-${account}`)),
    );
  return { store, client, shown, seen, archive, takeBack, accounts: byAccount.size };
}

describe("undo over two mailboxes", () => {
  it("shows every conversation from the press on, also between the two answers", async () => {
    const t = setup();
    expect(t.accounts).toBe(2);
    expect(t.shown()).toBe(6);
    await t.archive();
    expect(t.shown()).toBe(0);
    const answers = t.takeBack();
    expect(t.shown()).toBe(6);
    t.seen.length = 0;
    await Promise.all(answers);
    expect(t.shown()).toBe(6);
    // One answer arrives before the other: the second mailbox's rows used to leave the screen here.
    expect(new Set(t.seen)).toEqual(new Set([6]));
  });

  it("keeps them on screen without a connection, whatever else arrives", async () => {
    const t = setup();
    await t.archive();
    t.store.setConnected(false);
    const answers = t.takeBack();
    expect(t.shown()).toBe(6);
    for (let i = 0; i < 3; i++) t.store.emit();
    expect(t.shown()).toBe(6);
    t.store.setConnected(true);
    await Promise.all(answers);
    expect(t.shown()).toBe(6);
  });
});
