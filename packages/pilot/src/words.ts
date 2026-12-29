// Words for the interface's own sentences: small numbers, plurals, lists, names and subjects.
import type { Addr, PilotRow } from "./types.ts";

export const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** "six" up to ten, digits above. */
export const numberWord = (n: number): string => NUMBERS[n] ?? String(n);

export const capitalize = (s: string): string => {
  const first = Array.from(s)[0];
  return first ? first.toUpperCase() + s.slice(first.length) : s;
};

/** "Ana", "Ana and Ben", "Ana, Ben and Cleo". */
export function listOf(items: readonly string[]): string {
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** At most `max` names, then "and four more". Never "and one more" when that one name would fit. */
export function listSome(items: readonly string[], max = 3): string {
  if (items.length <= max + 1) return listOf(items);
  return `${items.slice(0, max).join(", ")} and ${numberWord(items.length - max)} more`;
}

/** "one receipt", "six newsletters". */
export const countOf = (n: number, one: string, many: string): string =>
  `${numberWord(n)} ${n === 1 ? one : many}`;

/** The noun of a triage category, singular and plural. */
export const CATEGORY_NOUNS: Readonly<Record<string, readonly [string, string]>> = {
  newsletters: ["newsletter", "newsletters"],
  receipts: ["receipt", "receipts"],
  notifications: ["notification", "notifications"],
  promotions: ["promotion", "promotions"],
  updates: ["update", "updates"],
  calendar: ["invitation", "invitations"],
  important: ["important message", "important messages"],
  personal: ["personal message", "personal messages"],
  other: ["message from lists and services", "messages from lists and services"],
};

/** The name to show for an address: its name, else the address itself. */
export const nameOf = (a: Addr | null | undefined): string =>
  a?.name?.replace(/\s+/g, " ").trim() || a?.email || "Unknown sender";

const ORGANISATION =
  /\b(?:inc|ltd|llc|gmbh|ag|team|support|news|newsletter|daily|weekly|bank|store|shop|service|services|billing|notifications?|alerts?|app|the)\b/i;

/** "Alpine Rail" writing from tickets@alpinerail.example: the domain is the name, and no person has the mailbox. */
function isCompany(name: string, email: string): boolean {
  const squash = (s: string) =>
    s
      .normalize("NFD")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
  const [local = "", domain = ""] = email.toLowerCase().split("@");
  const first = squash(name.split(" ")[0]!);
  return domain.replace(/-/g, "").split(".").includes(squash(name)) && !squash(local).includes(first);
}

/** "Ana" from "Ana Lopez". Organisations ("Notion Team"), handles and addresses keep their whole name. */
export function firstNameOf(a: Addr | null | undefined): string {
  let name = nameOf(a);
  if (name.includes("@") || ORGANISATION.test(name) || (a && isCompany(name, a.email))) return name;
  // "Lopez, Ana" is how some directories write it.
  const comma = /^([^,]+), ?([^,]+)$/.exec(name);
  if (comma) name = `${comma[2]} ${comma[1]}`;
  const words = name.replace(/^(?:dr|prof|mr|mrs|ms|herr|frau)\.? /i, "").split(" ");
  return words[0] || name;
}

/** How a sentence calls whoever a conversation is with: machines and lists by their whole name. */
export const shortNameOf = (row: PilotRow, who: Addr | null): string =>
  row.isBulk ? nameOf(who) : firstNameOf(who);

/** Who a conversation is with: the newest sender, else the first participant who is not the user. */
export function personOf(row: PilotRow, myEmails: ReadonlySet<string>): Addr | null {
  const mine = (a: Addr) => myEmails.has(a.email.toLowerCase());
  if (row.lastFrom && !mine(row.lastFrom)) return row.lastFrom;
  return row.participants.find((p) => !mine(p)) ?? row.lastFrom ?? null;
}

/** The subject without "Re:", "Fwd:" and the like. */
export const cleanSubject = (subject: string): string =>
  subject
    .replace(/^(?:\s*(?:re|fwd?|aw|wg|sv|tr|antw)\s*(?:\[\d+\])?\s*:)+/i, "")
    .replace(/\s+/g, " ")
    .trim();

/** “Lunch next week?”: a subject inside a sentence. Quotes within it become single ones. */
export const quoted = (s: string): string =>
  `“${s
    .replace(/"([^"]*)"/g, "‘$1’")
    .replace(/“/g, "‘")
    .replace(/”/g, "’")}”`;

/** Cuts at a word and adds "…". */
export function clip(s: string, max: number): string {
  const text = s.replace(/\s+/g, " ").trim();
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.!?-]+$/, "")}…`;
}

/** Ends a sentence with a full stop unless it already ends. */
export const stop = (s: string): string => (/[.!?…]["”’)]?$/.test(s) ? s : `${s}.`);
