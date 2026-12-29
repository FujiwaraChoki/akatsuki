// Which sentence a conversation opens with, and where on the glass it stood: the sheet grows out of it.
import { cleanSubject } from "@akatsuki/pilot";
import type { WrittenParagraph } from "./journal.ts";

export interface Origin {
  threadId: string;
  text: string;
  /** In window coordinates. */
  y: number;
  height: number;
}

let origin: Origin | null = null;
export const growFrom = (o: Origin | null): void => {
  origin = o;
};
/** The place the sheet for `threadId` grows from; null when it was opened from somewhere else. */
export const originOf = (threadId: string): Origin | null => (origin?.threadId === threadId ? origin : null);

/** The sentence today's page has for a conversation, else null (what was done is not what it is about). */
export function sentenceFor(page: readonly WrittenParagraph[], threadId: string): string | null {
  for (const p of page)
    for (const s of p.sentences)
      if (s.role === "person" && s.id === threadId) return s.segments.map((x) => x.text).join("");
  return null;
}

export const headingOf = (sentence: string | null, subject: string): string =>
  sentence ?? (cleanSubject(subject) || "No subject");

/** The subject of a new letter is written into its sentence: "about Moving dinner". The field holds both words. */
export const ABOUT = "about ";
/** What is left of the field without its first word, however that was cut into. */
export const subjectIn = (field: string): string =>
  field
    .replace(/\s*\n\s*/g, " ")
    .replace(/^about ?/, "")
    .replace(/^ +/, "");
