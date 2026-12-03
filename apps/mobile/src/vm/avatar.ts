// Avatars: who a row or a message stands for, and the letters on the tile. The tile colour comes from
// `@akatsuki/tokens` (`avatarColors`), keyed by the person's email so a sender has one colour on every client.
// Pure (no React Native) so it is unit-tested.
import type { AddrLike } from "./format.ts";

const LETTER = /\p{L}/u;

/** The first letter of `word` (skipping digits, quotes, brackets), uppercased, or null when it has none. */
function firstLetter(word: string): string | null {
  for (const ch of word) if (LETTER.test(ch)) return ch.toUpperCase();
  return null;
}

/** First and last of the words' first letters ("Ana Maria Lopez" → "AL", "Ana" → "A"). */
function fromWords(words: readonly string[]): string {
  const letters = words.map(firstLetter).filter((l): l is string => l !== null);
  if (letters.length === 0) return "";
  return letters.length === 1 ? letters[0]! : letters[0]! + letters[letters.length - 1]!;
}

/**
 * Up to two initials for an avatar: from the display name (first and last word), else from the address's local
 * part split on non-letters ("sam.example@x" → "SE"); "?" when neither has a letter.
 */
export function initialsOf(name: string | null | undefined, email: string | null | undefined): string {
  const clean = name?.trim().replace(/^["']+|["']+$/g, "") ?? "";
  // Some senders put their address in the name field: read it as one.
  const fromName = clean && !clean.includes("@") ? fromWords(clean.split(/\s+/)) : "";
  if (fromName) return fromName;
  const local = (clean.includes("@") ? clean : (email ?? "")).split("@")[0] ?? "";
  return fromWords(local.split(/[^\p{L}]+/u)) || "?";
}

/** The person an avatar shows, and the key its colour comes from (a lowercased email). */
export interface AvatarPerson {
  name?: string;
  email: string;
  key: string;
}

/**
 * The avatar of a thread row: the "primary other person". The last sender when it is not the user, else the
 * first participant who is not the user, else the user (keyed by the account's address, so "you" keep one colour).
 */
export function rowAvatar(
  participants: readonly AddrLike[],
  lastFrom: AddrLike | undefined,
  selfEmails: ReadonlySet<string>,
  accountEmail?: string,
): AvatarPerson {
  const isSelf = (a: AddrLike) => selfEmails.has(a.email.toLowerCase());
  const other = lastFrom && !isSelf(lastFrom) ? lastFrom : participants.find((a) => !isSelf(a));
  if (other) return { name: other.name, email: other.email, key: other.email.toLowerCase() };
  const me = lastFrom ?? participants[0];
  const email = me?.email ?? accountEmail ?? "";
  return { name: me?.name, email, key: (accountEmail ?? email).toLowerCase() };
}
