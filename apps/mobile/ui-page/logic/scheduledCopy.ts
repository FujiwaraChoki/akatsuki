import { kvDelete, kvGet, kvSet } from "../../src/lib/db";
import type { ComposeState } from "../../src/vm/compose";

const copyKey = (clientSendId: string) => `page:scheduled:${clientSendId}`;
/** The words of a letter that waits for its time are at the provider; this phone keeps the ones it wrote. */
export const keepScheduled = (clientSendId: string, letter: ComposeState): Promise<void> =>
  kvSet(copyKey(clientSendId), letter).catch(() => {});
export const scheduledCopy = (clientSendId: string): Promise<ComposeState | null> =>
  kvGet<ComposeState>(copyKey(clientSendId)).catch(() => null);
export const dropScheduled = (clientSendId: string): Promise<void> =>
  kvDelete(copyKey(clientSendId)).catch(() => {});
