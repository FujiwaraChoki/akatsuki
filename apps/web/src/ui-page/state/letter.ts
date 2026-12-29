// The new letter on the page. Its words and its envelope lie on the desk like those of a reply; this only remembers
// which letter it is, what was asked for, and which names still need an address.
import { createStore, type LetterStart, letterKey, subjectFor } from "@akatsuki/pilot";
import type { useBodies } from "../../backend/context.tsx";
import type { LocalDraft } from "../../compose/model.ts";
import { newDraft } from "../../compose/model.ts";
import { desk, editDraft, openDraft, putBack, replies } from "./desk.ts";
import type { Mail } from "./mail.tsx";
import { reviseReply } from "./prepare.tsx";

export interface Letter {
  key: string;
  instruction: string;
  unresolved: LetterStart["unresolved"];
  /** The subject is Akatsuki's guess until the person changes it. */
  subjectIsGuess: boolean;
}

export const letter = createStore<Letter | null>(null);

type How = Pick<Mail, "ai" | "mem" | "tz" | "accounts" | "identities" | "myEmails"> & {
  loader: ReturnType<typeof useBodies>;
};

/** Lays out an empty letter to be written by hand. */
export function blankLetter(how: How, over: { to?: LocalDraft["to"]; subject?: string } = {}): string {
  const draft = newDraft(how, over);
  const key = letterKey(draft.clientDraftId);
  openDraft(key, () => draft);
  replies.writeMyself(key);
  letter.set({ key, instruction: "", unresolved: [], subjectIsGuess: false });
  return key;
}

/** Starts a letter from what was said, and has it written. */
export async function beginLetter(start: LetterStart, how: How): Promise<void> {
  const draft = newDraft(how, { to: start.to, subject: start.subject });
  const key = letterKey(draft.clientDraftId);
  openDraft(key, () => ({
    ...draft,
    cc: start.cc,
    bcc: start.bcc,
    showCc: start.cc.length > 0,
    showBcc: start.bcc.length > 0,
  }));
  letter.set({ key, instruction: start.instruction, unresolved: start.unresolved, subjectIsGuess: true });
  if (!start.instruction) {
    if (how.ai.status("write") !== "ready") replies.writeMyself(key);
    return;
  }
  if (how.ai.status("write") !== "ready") {
    // Without Akatsuki the person's own words are the letter.
    replies.writeMyself(key);
    replies.edit(key, start.instruction);
    return;
  }
  await writeLetter(key, start.instruction, how);
}

export async function writeLetter(key: string, instruction: string, how: How): Promise<void> {
  const to = desk.get().get(key)?.draft.to ?? [];
  const result = await reviseReply(key, instruction, { ...how, detail: null, to });
  if (result === "done") guessSubject(key, instruction);
}

/** The subject follows the words until the person has written their own. */
export function guessSubject(key: string, instruction: string): void {
  const l = letter.get();
  if (l?.key !== key || !l.subjectIsGuess) return;
  const now = desk.get().get(key)?.draft.subject;
  if (now) return;
  const subject = subjectFor(instruction, replies.get(key).text);
  if (subject) editDraft(key, { subject }, true);
}

/** An unfinished letter from this device. */
export function resumeLetter(draft: LocalDraft): void {
  const key = letterKey(draft.clientDraftId);
  if (!desk.get().has(key)) {
    putBack(key, draft);
    replies.load(key, {
      text: draft.body,
      author: (draft as { author?: "you" | "akatsuki" }).author ?? "you",
    });
  }
  letter.set({ key, instruction: "", unresolved: [], subjectIsGuess: false });
}
