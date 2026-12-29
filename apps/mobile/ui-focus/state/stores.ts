// The stores of Focus: one of each for the signed-in person, outside React so that a conversation can be prepared
// before it is on screen and survives leaving it.
import type { ThreadBrief } from "@akatsuki/ai";
import { api } from "@akatsuki/convex";
import { createReplyStore, createStore, NEW_SESSION, type RunSession } from "@akatsuki/pilot";
import { WireError } from "@akatsuki/wire";
import { convex, requireWorker } from "../../src/lib/clients";
import { kvDelete, kvGet, kvSet } from "../../src/lib/db";
import { getDeviceId } from "../../src/lib/device";
import { newClientId } from "../../src/lib/ids";
import { toDraftContent } from "../../src/state/sendQueue";
import { createLetters, type Saved, savedKey } from "../logic/letters";

/** The reply on every conversation, and new letters. */
export const replies = createReplyStore();

/** What was handled on this device since the run was opened. */
export const session = createStore<RunSession>(NEW_SESSION);

/** Finished thread briefs by thread id, which is what orders the run and writes its sentences. */
export const briefs = createStore<ReadonlyMap<string, ThreadBrief>>(new Map());

// ───────────── what is typed on this device ─────────────

/** The letters kept on this device by key. Storage has no list of its own, so their keys are kept beside them. */
const KEPT = "focus:letters";
export const kept = createStore<ReadonlyMap<string, Saved>>(new Map());
let keptReady: Promise<void> | null = null;

/** Reads what earlier starts of the app left behind. */
export function loadKept(): Promise<void> {
  keptReady ??= (async () => {
    const keys = (await kvGet<string[]>(KEPT).catch(() => null)) ?? [];
    const found = await Promise.all(
      keys.map(async (k) => [k, await kvGet<Saved>(savedKey(k)).catch(() => null)] as const),
    );
    kept.set((m) => {
      const next = new Map(m);
      for (const [k, saved] of found) if (saved && !next.has(k)) next.set(k, saved);
      return next;
    });
  })();
  return keptReady;
}
async function keep(storageKey: string, value: Saved | null) {
  await loadKept();
  const key = storageKey.slice(savedKey("").length);
  const known = kept.get().has(key);
  if (!value && !known) return;
  kept.set((m) => {
    const next = new Map(m);
    if (value) next.set(key, value);
    else next.delete(key);
    return next;
  });
  if (known !== !!value) await kvSet(KEPT, [...kept.get().keys()]).catch(() => {});
}

export const letters = createLetters({
  replies,
  storage: {
    get: (key) => kvGet(key),
    set: async (key, value) => {
      await kvSet(key, value);
      await keep(key, value);
    },
    remove: async (key) => {
      await kvDelete(key);
      await keep(key, null);
    },
  },
  putDraft: async (state) =>
    requireWorker().putDraft(state.clientDraftId, {
      baseVersion: state.baseVersion,
      draft: toDraftContent(state),
      deviceId: await getDeviceId(),
    }),
  conflictVersion: (e) =>
    e instanceof WireError && e.code === "draft_version_conflict" && typeof e.version === "number"
      ? e.version
      : null,
  currentVersion: async (clientDraftId) =>
    (await convex?.query(api.drafts.get, { clientDraftId }))?.version ?? 0,
  discardDraft: async (clientDraftId) =>
    convex?.mutation(api.drafts.discard, { clientOpId: newClientId(), clientDraftId }),
});

/** Sign-out: nothing of this person stays in memory. */
export function clearFocus(): void {
  replies.clear();
  letters.clear();
  session.set(NEW_SESSION);
  briefs.set(new Map());
  kept.set(new Map());
  keptReady = null;
}
