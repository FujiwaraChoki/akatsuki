// People in a typed line: "Lena", "Sofia Rossi and Tomas", "ravi@studio.example", "the landlord".
import type { Addr } from "./types.ts";

export interface PersonRef {
  /** As typed. */
  text: string;
  /** Everyone it can mean. One: known. None: unknown. Several: ask, never pick. */
  matches: readonly Addr[];
}

const EMAIL = /^[^\s,;:<>()]+@[^\s,;:<>()]+\.[^\s,;:<>().!?]+/;

export const fold = (s: string): string =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const words = (s: string) =>
  fold(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Words that never name a person, so "ask for a date" does not look for someone called For. */
const NOT_NAMES = new Set(
  (
    "a an the this that these those it its i i'm i'll i'd we you he she they me him her them us everyone all " +
    "yes no not ok okay thanks sure sorry hi hello dear " +
    "about regarding re to for from with without of on in at by if whether when why how what which who where " +
    "and or but because saying asking say ask tell let make please new shorter longer more less some any my our " +
    "his their your"
  ).split(" "),
);

/**
 * Who `name` can mean among `people`: an address, or names that contain every word of it (an initial counts).
 * Two addresses under one name are one person, first address first, so pass the most used address first.
 */
export function matchPeople(
  name: string,
  people: readonly Addr[],
  options: { domain?: boolean } = {},
): Addr[] {
  const query = fold(name).replace(/^(?:the|my) /, "");
  if (!query) return [];
  const byEmail = people.filter((p) => p.email.toLowerCase() === query);
  if (byEmail.length > 0) return byEmail.slice(0, 1);
  const wanted = words(query);
  if (wanted.length === 0 || wanted.every((w) => NOT_NAMES.has(w))) return [];
  const hits = people.filter((p) => {
    const [local = "", domain = ""] = p.email.toLowerCase().split("@");
    const have = words(p.name?.trim() || local);
    const named = wanted.every((w, i) =>
      have.some((h) => h === w || (i > 0 && w.length === 1 && h.startsWith(w))),
    );
    // "github" for noreply@github.com, only where a sender is meant.
    return named || (options.domain === true && domain.split(".").slice(0, -1).includes(wanted.join("")));
  });
  const seen = new Set<string>();
  return hits.filter((p) => {
    const key = p.name?.trim() ? fold(p.name) : p.email.toLowerCase();
    return !seen.has(key) && !!seen.add(key);
  });
}

/** "Ravi's email" still means Ravi; "Ravi's assistant" is somebody else. */
const OWN_MAIL =
  /^(?:(?:last|latest) )?(?:e-?mails?|mails?|messages?|notes?|letters?|threads?|conversations?|questions?|requests?|invitations?|invites?|offers?|proposals?)(?![\p{L}\p{N}])/iu;

const trimPunct = (w: string) => w.replace(/[,;:.!?]+$/, "");

/** One person at the start of `text`. `loose` also takes lower-case unknown words up to a connecting word. */
function readPerson(
  text: string,
  people: readonly Addr[],
  loose: boolean,
): { ref: PersonRef; rest: string } | null {
  const email = EMAIL.exec(text)?.[0];
  if (email) {
    const known = people.find((p) => p.email.toLowerCase() === email.toLowerCase());
    return {
      ref: { text: email, matches: [known ?? { email: email.toLowerCase() }] },
      rest: text.slice(email.length),
    };
  }
  const tokens = text.split(" ");
  const first = trimPunct(tokens[0] ?? "");
  const article = /^(?:the|my)$/i.test(first);
  if (!first || (NOT_NAMES.has(first.toLowerCase()) && !article)) return null;
  const result = (n: number) => {
    const chunk = tokens.slice(0, n).join(" ");
    const after = tokens.slice(n).join(" ");
    if (/'s$/i.test(chunk) && /^[\p{L}\p{N}]/u.test(after)) {
      const owned = OWN_MAIL.exec(after)?.[0];
      const next = trimPunct(tokens[n]!);
      if (!owned && !NOT_NAMES.has(next.toLowerCase())) {
        const name = `${chunk} ${next}`;
        return {
          ref: { text: name, matches: matchPeople(name, people) },
          rest: after.slice(next.length).trim(),
        };
      }
      const name = chunk.slice(0, -2);
      return {
        ref: { text: name, matches: matchPeople(name, people) },
        rest: after.slice(owned?.length ?? 0).trim(),
      };
    }
    const name = trimPunct(chunk).replace(/'s$/i, "");
    return {
      ref: { text: name, matches: matchPeople(name, people) },
      rest: `${chunk.slice(name.length)} ${after}`.trim(),
    };
  };
  /** Punctuation inside the words means they are not one name. */
  const oneName = (n: number) => tokens.slice(0, n - 1).every((t) => t === trimPunct(t));
  for (let n = Math.min(4, tokens.length); n > 0; n--) {
    if (!oneName(n) || (n > 1 && NOT_NAMES.has(trimPunct(tokens[n - 1]!).toLowerCase()))) continue;
    const r = result(n);
    if (r.ref.matches.length > 0) return r;
    // "Mara's assistant": nobody known, and not Mara either.
    if (n === 1 && r.ref.text !== first && /'s /.test(r.ref.text) && matchPeople(first, people).length > 0)
      return r;
  }
  const upper = (t: string | undefined) =>
    !!t && /^\p{Lu}/u.test(t) && !NOT_NAMES.has(trimPunct(t).toLowerCase());
  if (upper(first)) {
    let n = 1;
    while (n < 3 && upper(tokens[n]) && oneName(n + 1)) n++;
    return result(n);
  }
  if (!loose) return null;
  let n = 1;
  while (n < tokens.length && oneName(n + 1) && !NOT_NAMES.has(trimPunct(tokens[n]!).toLowerCase())) n++;
  return n <= (article ? 4 : 3) && !(article && n === 1) ? result(n) : null;
}

/** The people a text starts with ("Lena, Ravi and Tomas about…") and what follows them. */
export function readPeople(
  text: string,
  people: readonly Addr[],
  options: { loose?: boolean } = {},
): { refs: PersonRef[]; rest: string } {
  const refs: PersonRef[] = [];
  let rest = text.trim();
  for (;;) {
    const separator = refs.length === 0 ? "" : /^(?:, and |, |and |& )/i.exec(rest)?.[0];
    if (separator === undefined) break;
    const next = readPerson(
      rest.slice(separator.length),
      people,
      options.loose === true && refs.length === 0,
    );
    if (!next) break;
    refs.push(next.ref);
    rest = next.rest.trim();
  }
  return { refs, rest };
}
