// The shapes the package reads. They are structural subsets of the client types (`ThreadRow`, `HomeResult`,
// `ThreadBrief`), so web and mobile rows flow in without casts and come back out with their own type.
import type { Addr, HomeReason, HomeSection } from "@akatsuki/mail-model";

export type { Addr } from "@akatsuki/mail-model";

/** What the package needs of a conversation (a `ThreadRow` fits). */
export interface PilotRow {
  _id: string;
  /** Which mailbox it is in: labels of one account mean nothing in another. */
  accountId?: string;
  subject: string;
  snippet: string;
  participants: readonly Addr[];
  lastFrom?: Addr;
  lastMessageAt: number;
  unreadCount: number;
  isBulk: boolean;
  labelKeys: readonly string[];
  hasAttachments?: boolean;
  triage?: { category: string; needsReply: boolean };
  snoozedUntil?: number;
  returnedAt?: number;
}

/** One `mail.home` item (a `HomeResult["items"]` entry fits). */
export interface PilotHomeItem<T extends PilotRow = PilotRow> {
  thread: T;
  section: HomeSection;
  reason: HomeReason;
}
