// The notation the showcase is written in, so that every conversation reads top to bottom as mail does.
import type { TriageCategory } from "../types.ts";
import type { PersonKey, SenderKey } from "./people.ts";

export type FileKey = keyof typeof import("./files.ts").FILES;

export interface Letter {
  /** `me` is Sami, from the conversation's account. */
  from: PersonKey | SenderKey | "me";
  /** Zurich time: "23 07:05" is 23 December 2026. */
  at: string;
  /** Default: everyone else in the conversation. */
  to?: (PersonKey | "me")[];
  cc?: PersonKey[];
  text?: string;
  html?: string;
  files?: FileKey[];
  /** Written from this identity instead of the account's own address. */
  as?: string;
  /** Carries the letter before it as quoted history, as most mail programs do. */
  quotes?: boolean;
}

/** Where a conversation is. `sent` is added on its own. */
export type Place = "inbox" | "archive" | "starred" | "snoozed" | "spam" | "trash" | "drafts" | "important";

export type ReplyKind = "yes" | "no" | "other";

export interface PreparedReply {
  label: string;
  kind: ReplyKind;
  /**
   * The words between greeting and sign-off. `{…}` marks a sentence that "make it shorter" leaves out; `[time]`
   * is a fill-in for the person.
   */
  say: string;
}

export interface Conversation {
  id: string;
  /** 1 work, 2 home. */
  account: 1 | 2;
  subject: string;
  letters: Letter[];
  at?: Place[];
  labels?: string[];
  category: TriageCategory;
  /** Someone waits for an answer from Sami. */
  asks?: boolean;
  unread?: boolean;
  /** Day and time it comes back, for `snoozed`. */
  until?: string;
  /** One line for lists: what it is, without the sender's name. */
  what: string;
  /** Sentences for the written page. `{Ravi}` is the linked name. */
  page?: string;
  brief: {
    tldr: string;
    points?: string[];
    asks?: string[];
    deadlines?: { text: string; due: string | null }[];
    replies?: [PreparedReply, PreparedReply, PreparedReply];
  };
  /** How Sami opens and closes to this person, when not "Hi Ravi," and "Best, Sami". */
  greeting?: string;
  signOff?: string;
  /**
   * Answers to particular instructions, on top of the general ones. `<date>` in `after` is the date the person
   * named ("yes but after the 5th"). `german` is the first reply in German.
   */
  write?: Partial<Record<"call" | "time" | "after" | "question" | "german", string>>;
}

const DAY = 86_400_000;

export { DAY };

/** Zurich is UTC+1 for all of the showcase. "23 07:05", or "2027-01-04 08:00". */
export function zurich(at: string): number {
  const m = /^(?:(\d{4})-(\d\d)-)?(\d{1,2}) (\d\d):(\d\d)$/.exec(at);
  if (!m) throw new Error(`Not a time: ${at}`);
  const [, y, mo, d, h, min] = m;
  return Date.UTC(Number(y ?? 2026), Number(mo ?? 12) - 1, Number(d), Number(h) - 1, Number(min));
}

/** 2026-12-23 09:12 in Zurich. */
export const SHOWCASE_NOW = zurich("23 09:12");
