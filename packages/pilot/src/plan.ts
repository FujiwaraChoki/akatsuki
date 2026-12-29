// What a command will do, before it does it: a title in plain words, the conversations it touches, each of which
// can be taken out, and one button that says what happens. Conversations come from the loaded rows when the
// words are plain filters, and from the injected search otherwise. Nothing here changes mail.
import { parseQuery, SYS } from "@akatsuki/mail-model";
import type { ActIntent, CommandContext, CommandLabel, Intent, Place, Skill, Verb } from "./command.ts";
import type { PersonRef } from "./people.ts";
import {
  inCategory,
  isEmptySelection,
  isFrom,
  NO_SELECTION,
  parseSelection,
  type Selection,
  selectionQuery,
  selects,
} from "./selection.ts";
import { onPhrase, snoozePresets, untilPhrase } from "./time.ts";
import type { Addr, PilotRow } from "./types.ts";
import {
  CATEGORY_NOUNS,
  capitalize,
  cleanSubject,
  countOf,
  firstNameOf,
  listOf,
  nameOf,
  personOf,
} from "./words.ts";

export interface PlanContext<T extends PilotRow> extends CommandContext {
  myEmails: ReadonlySet<string>;
  /** Thread ids of the results or plan on screen, for "archive those". */
  shown?: readonly string[];
  /** Runs a query in the search grammar. */
  search?: (query: string) => Promise<readonly T[]>;
  /** The `nl_search` feature: a sentence to a query. Leave it out when AI is off; a local reading is used. */
  nlSearch?: (sentence: string) => Promise<{ query: string; explanation: string }>;
  /** False when `rows` is only the part of the inbox loaded so far; the plan then says so with `partial`. */
  complete?: boolean;
}

export interface PlanItem {
  threadIds: string[];
  name: string;
  /** The subject, or the snippet when there is none. */
  line: string;
  at: number;
  /** False on the last one left: close the plan instead. */
  removable: boolean;
  /** `block` and `unsubscribe`: whom it is about. The thread is the newest one from them. */
  sender?: Addr;
}

export interface ActPlan {
  kind: "act";
  /** "Archive six newsletters". */
  title: string;
  /** "Archive 6". */
  button: string;
  /** What happens beyond the conversations in the list, when there is something: "New mail … goes to the trash." */
  consequence?: string;
  items: PlanItem[];
  /** Trash, spam, and everything that touches more than one conversation or came from a search. */
  needsConfirm: boolean;
  params: {
    verb: Verb;
    until: number | null;
    label: CommandLabel | null;
    /** Set when the conversations are in several accounts: the id of the label of this name in each one's own. */
    labelIds?: Readonly<Record<string, string>>;
    note: string | null;
  };
  /** Only a part was looked at (loaded mail, or not everything on screen was in `rows`): there may be more. */
  partial: boolean;
  /** How the title speaks of the items; `withoutItem` needs it. */
  wording: {
    noun: readonly [string, string] | null;
    from: string | null;
    when: string | null;
    /** Found by a search or a guess, not by plain filters. */
    searched: boolean;
  };
}

export interface Choice {
  label: string;
  detail: string | null;
  /** Plan this instead. */
  intent: Intent;
}

export type Plan<T extends PilotRow = PilotRow> =
  | ActPlan
  /** Something is unclear. Show the choices; without any, let the person type again. */
  | { kind: "question"; title: string; choices: Choice[] }
  /** Understood, but there is nothing to do it to. */
  | { kind: "nothing"; title: string }
  | { kind: "error"; title: string; retryable: boolean }
  | {
      kind: "reply";
      title: string;
      threadId: string;
      person: Addr | null;
      /** Everyone who was named, when there were several: they are all in this conversation, so answer everyone. */
      people?: Addr[];
      instruction: string;
      /** Other conversations with the same person, newest first. */
      alternatives: PlanItem[];
    }
  | { kind: "revise"; title: string; instruction: string }
  | {
      kind: "compose";
      title: string;
      recipients: Addr[];
      /** Names without an address: ask for one before sending. */
      unresolved: string[];
      instruction: string;
      subjectHint: string | null;
    }
  | { kind: "find"; title: string; query: string; explanation: string | null; rows: T[]; guess: boolean }
  | { kind: "navigate"; title: string; to: Place; label: CommandLabel | null }
  | { kind: "undo"; title: string }
  | { kind: "send"; title: string; at: number | null };

/** Passing a conversation on. Only for interfaces that say they can (`can` has "forward"). */
export interface ForwardPlan {
  kind: "forward";
  title: string;
  threadId: string;
  recipients: Addr[];
  /** Names without an address: ask for one before sending. */
  unresolved: string[];
  /** What to say with it; empty when nothing was said. */
  instruction: string;
  /** Other conversations the words can mean, newest first. */
  alternatives: PlanItem[];
}

const CONFIRMED: ReadonlySet<Verb> = new Set(["trash", "spam", "block", "unsubscribe"]);

/** The rows an action changes: archiving what is archived already would be a claim, not an action. */
function changes(verb: Verb, row: PilotRow, labelId: string | null): boolean {
  const has = (key: string) => row.labelKeys.includes(key);
  const unread = row.unreadCount > 0 || has(SYS.unread);
  switch (verb) {
    case "archive":
      return has(SYS.inbox);
    case "read":
      return unread;
    case "unread":
      return !unread;
    case "star":
      return !has(SYS.starred);
    case "unstar":
      return has(SYS.starred);
    case "trash":
      return !has(SYS.trash);
    case "spam":
      return !has(SYS.spam);
    case "label":
      return labelId === null || !has(`l:${labelId}`);
    case "snooze":
    case "remind":
      return !has(SYS.trash) && !has(SYS.spam);
    case "block":
    case "unsubscribe":
    case "mute":
      return true;
  }
}

const itemOf = (row: PilotRow, myEmails: ReadonlySet<string>): PlanItem => ({
  threadIds: [row._id],
  name: nameOf(personOf(row, myEmails)),
  line: cleanSubject(row.subject) || row.snippet.trim() || "(no subject)",
  at: row.lastMessageAt,
  removable: true,
});

/** Title, button and confirmation from what is left in the plan. */
function describe(plan: Pick<ActPlan, "items" | "params" | "partial" | "wording" | "consequence">): ActPlan {
  const { items, params, wording } = plan;
  const n = items.length;
  const single = n === 1 ? items[0]! : null;
  const [one, many] = wording.noun ?? ["conversation", "conversations"];
  const from = wording.from ? ` from ${wording.from}` : "";
  const them = single ? `the conversation with ${single.name}` : `${countOf(n, one, many)}${from}`;
  const count = single ? "" : ` ${n}`;
  const when = wording.when ?? "";
  const label = params.label?.name ?? "";
  const words: Record<Verb, [title: string, button: string]> = {
    archive: [`Archive ${them}`, `Archive${count}`],
    trash: [`Move ${them} to the trash`, `Delete${count}`],
    spam: [`Report ${them} as spam`, `Report${count}`],
    read: [`Mark ${them} as read`, `Mark${count} read`],
    unread: [`Mark ${them} as unread`, `Mark${count} unread`],
    star: [`Star ${them}`, `Star${count}`],
    unstar: [`Remove the star from ${them}`, `Unstar${count}`],
    label: [`Label ${them} ${label}`, `Label${count}`],
    snooze: [`Put ${single ? single.name : them} off until ${when}`, `Snooze${count}`],
    remind: [`Remind you about ${them} ${when}`, "Set reminder"],
    block: [`Block ${single ? single.name : them}`, `Block${count}`],
    unsubscribe: [`Unsubscribe from ${single ? single.name : them}`, `Unsubscribe${count}`],
    mute: ["", ""],
  };
  const [title, button] = words[params.verb];
  return {
    kind: "act",
    ...plan,
    title,
    button,
    ...(params.verb === "block" && {
      consequence: single
        ? "This conversation and everything new from them goes to the trash."
        : "These conversations and everything new from them go to the trash.",
    }),
    items: items.map((i) => (i.removable === n > 1 ? i : { ...i, removable: n > 1 })),
    needsConfirm: CONFIRMED.has(params.verb) || n > 1 || wording.searched,
  };
}

/** The plan without one conversation; null when that was the last. */
export function withoutItem(plan: ActPlan, threadId: string): ActPlan | null {
  const items = plan.items.filter((i) => !i.threadIds.includes(threadId));
  return items.length === 0 ? null : describe({ ...plan, items });
}

export const planThreadIds = (plan: ActPlan): string[] => plan.items.flatMap((i) => i.threadIds);

// ───────────── questions ─────────────

const refsOf = (s: Selection | null): PersonRef[] =>
  s ? [...s.people, ...refsOf(s.or), ...refsOf(s.except)] : [];

const swapIn = (s: Selection, ref: PersonRef, by: PersonRef): Selection => ({
  ...s,
  people: s.people.map((p) => (p === ref ? by : p)),
  or: s.or && swapIn(s.or, ref, by),
  except: s.except && swapIn(s.except, ref, by),
});

/** The first name in the intent that means several people, as a question. */
function whichPerson(intent: Intent): Extract<Plan, { kind: "question" }> | null {
  const refs =
    intent.kind === "act"
      ? refsOf(intent.selection)
      : intent.kind === "compose"
        ? intent.recipients
        : intent.kind === "forward"
          ? [...refsOf(intent.what), ...intent.to]
          : intent.kind === "reply" && intent.to !== "open"
            ? [intent.to, ...(intent.also ?? [])]
            : [];
  const ref = refs.find((r) => r.matches.length > 1);
  if (!ref) return null;
  const choose = (person: Addr): Intent => {
    const by: PersonRef = { text: nameOf(person), matches: [person] };
    if (intent.kind === "act") return { ...intent, selection: swapIn(intent.selection, ref, by) };
    if (intent.kind === "compose")
      return { ...intent, recipients: intent.recipients.map((r) => (r === ref ? by : r)) };
    const swap = (r: PersonRef) => (r === ref ? by : r);
    if (intent.kind === "forward")
      return { ...intent, what: swapIn(intent.what, ref, by), to: intent.to.map(swap) };
    const reply = intent as Extract<Intent, { kind: "reply" }>;
    return {
      ...reply,
      to: swap(reply.to as PersonRef),
      ...(reply.also && { also: reply.also.map(swap) }),
    };
  };
  return {
    kind: "question",
    title: `Which ${ref.text}?`,
    choices: ref.matches.map((p) => ({
      label: nameOf(p),
      detail: p.name ? p.email : null,
      intent: choose(p),
    })),
  };
}

const sameName = (a: { name: string }, b: { name: string }) => a.name.toLowerCase() === b.name.toLowerCase();

/** What an action still needs before it can be planned. */
function whatIsMissing(intent: ActIntent, ctx: CommandContext): Extract<Plan, { kind: "question" }> | null {
  if ((intent.verb === "snooze" || intent.verb === "remind") && intent.until === null)
    return {
      kind: "question",
      title: intent.verb === "snooze" ? "Until when?" : "When?",
      choices: snoozePresets(ctx.now, ctx.timeZone).map((p) => ({
        label: p.label,
        detail: capitalize(untilPhrase(p.at, ctx.now, ctx.timeZone)),
        intent: { ...intent, until: p.at },
      })),
    };
  if (intent.verb === "label" && !intent.label?.id)
    return {
      kind: "question",
      title: intent.label?.name
        ? `There is no label called ${intent.label.name}. Use another one?`
        : "Which label?",
      choices: ctx.labels
        .filter((l, i) => ctx.labels.findIndex((x) => sameName(x, l)) === i)
        .map((l) => ({
          label: l.name,
          detail: null,
          intent: { ...intent, label: { id: l._id, name: l.name } },
        })),
    };
  return null;
}

// ───────────── resolving ─────────────

const SEARCH_FAILED = {
  kind: "error",
  title: "The search did not finish. Check the connection and try again.",
  retryable: true,
} as const;

/** Text that already uses the grammar is searched as it is. */
const isQuery = (s: string) =>
  /(?:^|[\s(-])(?:from|to|cc|subject|label|in|is|has|category|before|after|older_than|newer_than|account|list|filename):\S/i.test(
    s,
  );

/** A sentence as a query: typed operators as they are, then `nl_search`, then a local reading of the words. */
async function toQuery<T extends PilotRow>(
  sentence: string,
  ctx: PlanContext<T>,
): Promise<{ query: string; explanation: string | null }> {
  if (isQuery(sentence)) return { query: sentence, explanation: null };
  if (ctx.nlSearch)
    try {
      const { query, explanation } = await ctx.nlSearch(sentence);
      const { errors } = parseQuery(query, { nowAt: ctx.now, timezone: ctx.timeZone });
      if (query.trim() && errors.length === 0)
        return { query: query.trim(), explanation: explanation.trim() || null };
    } catch {
      // The local reading below still finds something without AI.
    }
  return {
    query: selectionQuery(parseSelection(sentence, ctx), ctx.timeZone) || sentence,
    explanation: null,
  };
}

type Resolved<T> =
  | { rows: T[]; searched: boolean; missing?: boolean }
  | Extract<Plan, { kind: "question" | "error" }>;

async function resolve<T extends PilotRow>(
  s: Selection,
  rows: readonly T[],
  ctx: PlanContext<T>,
): Promise<Resolved<T>> {
  const byId = (ids: readonly string[]) => rows.filter((r) => ids.includes(r._id));
  if (isEmptySelection(s) || (s.open && !ctx.open) || (s.shown && !ctx.shown?.length))
    return { kind: "question", title: "Which conversations?", choices: [] };
  let found: { rows: T[]; searched: boolean; missing?: boolean };
  if (s.open) found = { rows: byId([ctx.open!.threadId]), searched: false };
  else if (s.shown) {
    const ids = s.nth ? ctx.shown!.slice(s.nth[0], s.nth[1] ?? undefined) : ctx.shown!;
    found = { rows: byId(ids), searched: false };
    if (found.rows.length < ids.length) found.missing = true;
  } else {
    const local = rows.filter((r) => selects(s, r, ctx.myEmails));
    const unknown = s.people.some((p) => p.matches.length === 0) && local.length === 0;
    if ((s.text === null && !unknown) || !ctx.search) found = { rows: local, searched: s.text !== null };
    else
      try {
        const { except: _, ...plain } = s;
        const phrase = s.except ? s.phrase.slice(0, s.phrase.length - s.except.phrase.length) : s.phrase;
        const sentence = phrase.replace(
          /,? (?:except(?: for)?|but(?: not| keep| leave)?|apart from|other than|excluding|besides) $/i,
          "",
        );
        const { query } = ctx.nlSearch
          ? await toQuery(sentence, ctx)
          : { query: selectionQuery({ ...plain, except: null }, ctx.timeZone) };
        found = { rows: [...(await ctx.search(query))], searched: true };
      } catch {
        return SEARCH_FAILED;
      }
  }
  // Bulk mail that triage has not read yet is only a guess: leave it out when there is mail that surely fits.
  if (s.categories.length > 0 && !s.or) {
    const sure = found.rows.filter((r) => inCategory(r, s.categories).sure);
    if (sure.length > 0) found = { ...found, rows: sure };
  }
  if (s.limit !== null) {
    const newest = [...found.rows].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
    found = { ...found, rows: newest.slice(0, s.limit) };
  }
  if (!s.except) return found;
  const out = await resolve(s.except, found.rows, { ...ctx, search: undefined });
  if ("kind" in out) return out;
  // Leaving out something that was not found would act on exactly what the person wanted to keep.
  if (out.rows.length === 0 && s.except.text !== null)
    return {
      kind: "question",
      title: `I could not find ${s.except.phrase}, so nothing would be left out. Which conversations do you mean?`,
      choices: [],
    };
  const keep = new Set(out.rows.map((r) => r._id));
  return { rows: found.rows.filter((r) => !keep.has(r._id)), searched: found.searched };
}

const VERB_WORDS: Record<Verb, string> = {
  archive: "archive",
  trash: "delete",
  spam: "report",
  read: "mark as read",
  unread: "mark as unread",
  star: "star",
  unstar: "unstar",
  label: "label",
  snooze: "put off",
  remind: "be reminded of",
  block: "block",
  unsubscribe: "unsubscribe from",
  mute: "mute",
};

/** Why an action would change nothing about conversations that were found. */
function alreadySo<T extends PilotRow>(
  intent: ActIntent,
  rows: readonly T[],
  s: Selection,
  ctx: PlanContext<T>,
  labelFor: (r: T) => string | null,
): string {
  const one = rows.length === 1;
  const who = s.open
    ? "This conversation"
    : one
      ? `The conversation with ${nameOf(personOf(rows[0]!, ctx.myEmails))}`
      : rows.length === 2
        ? "Both conversations"
        : `All ${countOf(rows.length, "conversation", "conversations")}`;
  const [are, have] = one ? ["is", "has"] : ["are", "have"];
  if (intent.verb === "label" && rows.some((r) => labelFor(r) === null))
    return `There is no label called ${intent.label!.name} in ${one ? "its" : "their"} account.`;
  const state: Record<Verb, string> = {
    archive: `${are} archived already`,
    read: `${are} read already`,
    unread: `${are} unread already`,
    star: `${have} a star already`,
    unstar: `${have} no star`,
    label: `${have} the label ${intent.label?.name ?? ""} already`,
    trash: `${are} in the trash already`,
    spam: `${are} in spam already`,
    snooze: `${are} in the trash or in spam`,
    remind: `${are} in the trash or in spam`,
    block: `${are} as before`,
    unsubscribe: `${are} as before`,
    mute: `${are} as before`,
  };
  return `${who} ${state[intent.verb]}.`;
}

async function planAct<T extends PilotRow>(
  intent: ActIntent,
  rows: readonly T[],
  ctx: PlanContext<T>,
): Promise<Plan<T>> {
  const missing = whatIsMissing(intent, ctx);
  if (missing) return missing;
  if (intent.verb === "block" || intent.verb === "unsubscribe" || intent.verb === "mute")
    return planSenders(intent, intent.verb, rows, ctx);
  const s = intent.selection;
  const found = await resolve(s, rows, ctx);
  if ("kind" in found) return found;
  const labelId = intent.label?.id ?? null;
  const partial = !!found.missing || (ctx.complete === false && !s.open && !s.shown && !found.searched);
  // Two accounts can both have a "Travel": each conversation gets the one of its own account.
  const labels = intent.label ? ctx.labels.filter((l) => sameName(l, intent.label!)) : [];
  const labelFor = (r: T): string | null =>
    r.accountId === undefined || labels.every((l) => l.accountId === undefined)
      ? labelId
      : (labels.find((l) => l.accountId === r.accountId)?._id ?? null);
  const seen = new Set<string>();
  const usable = found.rows
    .filter((r) => !seen.has(r._id) && !!seen.add(r._id))
    .filter((r) => s.open || !r.labelKeys.some((k) => k === SYS.trash || k === SYS.spam));
  const targets = usable
    .filter((r) => (intent.verb !== "label" || labelFor(r) !== null) && changes(intent.verb, r, labelFor(r)))
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  // Then only untriaged bulk mail fits: a guess, so it is shown before it happens.
  const guessed = s.categories.length > 0 && !s.or && !targets.some((r) => inCategory(r, s.categories).sure);
  const names = s.or
    ? []
    : s.people.map((p) => (p.matches.length === 1 ? firstNameOf(p.matches[0]) : p.text));
  const from = names.length > 0 ? listOf(names) : null;
  const category = s.categories.length === 1 && !s.or ? s.categories[0]! : null;
  if (targets.length === 0) {
    if (s.text !== null && found.rows.length === 0)
      return { kind: "nothing", title: `Nothing matches “${s.phrase}”.` };
    if (usable.length > 0) return { kind: "nothing", title: alreadySo(intent, usable, s, ctx, labelFor) };
    const what = category ? `are no ${CATEGORY_NOUNS[category]![1]}` : "is nothing";
    // Archiving is about the inbox by itself. For the rest, say where was looked: the mail may be elsewhere.
    const where = partial
      ? " in the mail loaded so far"
      : intent.verb === "archive" || found.searched
        ? ""
        : " in the inbox";
    return {
      kind: "nothing",
      title: `There ${what}${from ? ` from ${from}` : ""} to ${VERB_WORDS[intent.verb]}${where}.`,
    };
  }
  const sure =
    category !== null &&
    targets.every((r) => inCategory(r, [category]).sure && inCategory(r, [category]).match);
  const at = intent.until;
  const ids = new Set(targets.map(labelFor));
  const [ownLabel] = ids;
  // "everything" or "from yesterday" named nobody and nothing, also when it is only one conversation today.
  const vague =
    !s.open && !s.shown && !s.or && s.people.length === 0 && s.categories.length === 0 && s.text === null;
  return describe({
    items: targets.map((r) => itemOf(r, ctx.myEmails)),
    params: {
      verb: intent.verb,
      until: at,
      label: intent.label && ownLabel ? { _id: ownLabel, name: intent.label.name } : null,
      ...(ids.size > 1 && {
        labelIds: Object.fromEntries(targets.map((r) => [r._id, labelFor(r)!])),
      }),
      note: intent.note,
    },
    partial,
    wording: {
      noun: sure ? CATEGORY_NOUNS[category]! : null,
      from,
      when:
        at === null ? null : (intent.verb === "remind" ? onPhrase : untilPhrase)(at, ctx.now, ctx.timeZone),
      searched: found.searched || guessed || vague,
    },
  });
}

/** Blocking, unsubscribing, and what to do instead of muting. One item per sender, and never without a yes. */
async function planSenders<T extends PilotRow>(
  intent: ActIntent,
  verb: "block" | "unsubscribe" | "mute",
  rows: readonly T[],
  ctx: PlanContext<T>,
): Promise<Plan<T>> {
  const s = intent.selection;
  const named = s.open || s.shown || s.people.length > 0 || s.categories.length > 0 || s.text !== null;
  if (!named || (s.open && !ctx.open))
    return {
      kind: "question",
      title:
        verb === "block"
          ? "Who should be blocked?"
          : verb === "mute"
            ? "Which conversation should be quiet?"
            : "Which list should stop?",
      choices: [],
    };
  const mine = (r: T) => ctx.myEmails.has(personOf(r, ctx.myEmails)?.email.toLowerCase() ?? "");
  let found = await resolve(s, rows, ctx);
  if ("kind" in found) return found;
  if (found.rows.length === 0 && ctx.search && s.people.length > 0)
    try {
      found = { rows: [...(await ctx.search(selectionQuery(s, ctx.timeZone)))], searched: true };
    } catch {
      return SEARCH_FAILED;
    }
  const mail = found.rows
    .filter((r) => personOf(r, ctx.myEmails) && !mine(r))
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  if (mail.length === 0) {
    const who = s.people.length > 0 ? listOf(s.people.map((p) => p.text)) : null;
    return {
      kind: "nothing",
      title: who ? `No mail from ${who} was found.` : `Nothing matches “${s.phrase}”.`,
    };
  }
  const only = nameOf(personOf(mail[0]!, ctx.myEmails));
  const single = new Set(mail.map((r) => personOf(r, ctx.myEmails)!.email.toLowerCase())).size === 1;
  const instead = (to: "block" | "unsubscribe" | "archive"): Choice => ({
    label:
      to === "archive"
        ? `Archive ${mail.length === 1 ? "it" : `${mail.length} conversations`}`
        : `${to === "block" ? "Block" : "Unsubscribe from"} ${single ? only : "the senders"}`,
    detail:
      to === "block" ? "New mail goes to the trash" : to === "archive" ? "An answer brings it back" : null,
    intent: { ...intent, verb: to },
  });
  if (verb === "mute") {
    const list = mail.every((r) => r.isBulk);
    const stopping = list ? "unsubscribe" : "block";
    return {
      kind: "question",
      title: "A conversation cannot be muted. What should happen instead?",
      choices: [
        ...(mail.some((r) => r.labelKeys.includes(SYS.inbox)) ? [instead("archive")] : []),
        ...(ctx.can?.has(stopping) ? [instead(stopping)] : []),
      ],
    };
  }
  if (!ctx.can?.has(verb))
    return {
      kind: "nothing",
      title: single
        ? `Open the conversation with ${only} to ${verb === "block" ? "block them" : "unsubscribe"}.`
        : `Open one of the conversations to ${verb}.`,
    };
  // People do not have a list to leave.
  const usable = verb === "unsubscribe" ? mail.filter((r) => r.isBulk) : mail;
  if (usable.length === 0)
    return {
      kind: "question",
      title: `${single ? `${only} is a person` : "These are people"}, not a mailing list.`,
      choices: ctx.can.has("block") ? [instead("block")] : [],
    };
  const seen = new Set<string>();
  const items = usable.flatMap((r) => {
    const sender = personOf(r, ctx.myEmails)!;
    const key = sender.email.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...itemOf(r, ctx.myEmails), sender }];
  });
  const category = s.categories.length === 1 && !s.or && s.people.length === 0 ? s.categories[0]! : null;
  const sure = category !== null && usable.every((r) => inCategory(r, [category]).sure);
  return describe({
    items,
    params: { verb, until: null, label: null, note: null },
    partial: !!found.missing || (ctx.complete === false && s.categories.length > 0),
    wording: {
      noun: sure ? CATEGORY_NOUNS[category]! : ["sender", "senders"],
      from: null,
      when: null,
      searched: true,
    },
  });
}

/** Takes part in the conversation, whoever wrote last. */
const takesPart = (row: PilotRow, ref: PersonRef, myEmails: ReadonlySet<string>): boolean =>
  isFrom(row, ref, myEmails) ||
  row.participants.some((p) => ref.matches.some((m) => m.email.toLowerCase() === p.email.toLowerCase()));

async function planForward<T extends PilotRow>(
  intent: Extract<Intent, { kind: "forward" }>,
  rows: readonly T[],
  ctx: PlanContext<T>,
): Promise<Plan<T> | ForwardPlan> {
  const { what } = intent;
  const found = await resolve(what, rows, ctx);
  if ("kind" in found)
    return found.kind === "question" && found.choices.length === 0
      ? { ...found, title: "Which conversation should be forwarded?" }
      : found;
  const mail = found.rows
    .filter((r) => what.open || !r.labelKeys.some((k) => k === SYS.trash || k === SYS.spam))
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  const newest = mail[0];
  if (!newest) return { kind: "nothing", title: `Nothing matches “${what.phrase}”.` };
  const from = firstNameOf(personOf(newest, ctx.myEmails));
  if (!ctx.can?.has("forward"))
    return { kind: "nothing", title: `Open the conversation with ${from} to forward it.` };
  const { recipients, unresolved } = planCompose({
    kind: "compose",
    recipients: intent.to,
    instruction: "",
    subjectHint: null,
  });
  const names = [...recipients.map(firstNameOf), ...unresolved];
  return {
    kind: "forward",
    title: `Forward the conversation with ${from}${names.length > 0 ? ` to ${listOf(names)}` : ""}`,
    threadId: newest._id,
    recipients,
    unresolved,
    instruction: intent.instruction,
    alternatives: mail.slice(1, 6).map((r) => itemOf(r, ctx.myEmails)),
  };
}

/** "tell Tomas and Aiko …": the newest conversation they are all in, or a new letter to all of them. */
async function planReplyToAll<T extends PilotRow>(
  refs: readonly PersonRef[],
  instruction: string,
  rows: readonly T[],
  ctx: PlanContext<T>,
): Promise<Plan<T>> {
  const letter = planCompose({ kind: "compose", recipients: refs, instruction, subjectHint: null });
  if (letter.unresolved.length > 0) return letter;
  const shared = (list: readonly T[]) =>
    list
      .filter(
        (r) =>
          !r.isBulk &&
          refs.every((ref) => takesPart(r, ref, ctx.myEmails)) &&
          !r.labelKeys.some((k) => k === SYS.trash || k === SYS.spam || k === SYS.drafts),
      )
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  let mail = shared(rows);
  if (mail.length === 0 && ctx.search)
    try {
      mail = shared(await ctx.search(selectionQuery({ ...NO_SELECTION, people: refs }, ctx.timeZone)));
    } catch {
      return SEARCH_FAILED;
    }
  const others = (r: T) => r.participants.filter((p) => !ctx.myEmails.has(p.email.toLowerCase())).length;
  // Only the two of them comes before a round with others in it.
  const best = mail.find((r) => others(r) === refs.length) ?? mail[0];
  if (!best) return letter;
  return {
    kind: "reply",
    title: `Reply to ${listOf(letter.recipients.map(firstNameOf))}`,
    threadId: best._id,
    person: letter.recipients[0]!,
    people: letter.recipients,
    instruction,
    alternatives: mail
      .filter((r) => r !== best)
      .slice(0, 5)
      .map((r) => itemOf(r, ctx.myEmails)),
  };
}

async function planReply<T extends PilotRow>(
  intent: Extract<Intent, { kind: "reply" }>,
  rows: readonly T[],
  ctx: PlanContext<T>,
): Promise<Plan<T>> {
  const { to, instruction } = intent;
  if (to === "open") {
    if (!ctx.open) return { kind: "question", title: "Who should get this?", choices: [] };
    const person = ctx.open.people[0] ?? null;
    return {
      kind: "reply",
      title: person ? `Reply to ${firstNameOf(person)}` : "Reply",
      threadId: ctx.open.threadId,
      person,
      instruction,
      alternatives: [],
    };
  }
  if (intent.also && intent.also.length > 0)
    return planReplyToAll([to, ...intent.also], instruction, rows, ctx);
  const usable = (list: readonly T[]) =>
    list
      .filter(
        (r) => isFrom(r, to, ctx.myEmails) && !r.labelKeys.some((k) => k === SYS.trash || k === SYS.spam),
      )
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  let mail = usable(rows);
  if (mail.length === 0 && ctx.search)
    try {
      mail = usable(await ctx.search(selectionQuery({ ...NO_SELECTION, people: [to] }, ctx.timeZone)));
    } catch {
      return SEARCH_FAILED;
    }
  const newest = mail[0];
  if (newest) {
    const person = personOf(newest, ctx.myEmails);
    return {
      kind: "reply",
      title: `Reply to ${firstNameOf(person)}`,
      threadId: newest._id,
      person,
      instruction,
      alternatives: mail.slice(1, 6).map((r) => itemOf(r, ctx.myEmails)),
    };
  }
  // Nobody wrote yet: it is a new message.
  if (to.matches.length === 1)
    return planCompose({ kind: "compose", recipients: [to], instruction, subjectHint: null });
  return { kind: "question", title: `I do not know who ${to.text} is. What is the address?`, choices: [] };
}

function planCompose(intent: Extract<Intent, { kind: "compose" }>): Extract<Plan, { kind: "compose" }> {
  const recipients = intent.recipients.flatMap((r) => (r.matches.length === 1 ? [r.matches[0]!] : []));
  const unresolved = intent.recipients.filter((r) => r.matches.length === 0).map((r) => r.text);
  const names = [...recipients.map(firstNameOf), ...unresolved];
  return {
    kind: "compose",
    title: names.length > 0 ? `Write to ${listOf(names)}` : "Write a message",
    recipients,
    unresolved,
    instruction: intent.instruction,
    subjectHint: intent.subjectHint,
  };
}

const PLACE_TITLES: Record<Place, string> = {
  home: "Today",
  all: "All mail",
  inbox: "Inbox",
  sent: "Sent",
  drafts: "Drafts",
  snoozed: "Snoozed",
  scheduled: "Scheduled",
  starred: "Starred",
  spam: "Spam",
  trash: "Trash",
  settings: "Settings",
  help: "Keyboard shortcuts",
  label: "Label",
};

/**
 * Resolves an intent. `rows` are the conversations at hand (the inbox, plus the open one). Never rejects: a
 * failed search is a plan of kind `error`.
 */
export async function planCommand<T extends PilotRow>(
  intent: Intent,
  rows: readonly T[],
  ctx: PlanContext<T> & { can: ReadonlySet<Skill> },
): Promise<Plan<T> | ForwardPlan>;
export async function planCommand<T extends PilotRow>(
  intent: Intent,
  rows: readonly T[],
  ctx: PlanContext<T>,
): Promise<Plan<T>>;
export async function planCommand<T extends PilotRow>(
  intent: Intent,
  rows: readonly T[],
  ctx: PlanContext<T>,
): Promise<Plan<T> | ForwardPlan> {
  const who = whichPerson(intent);
  if (who) return who;
  switch (intent.kind) {
    case "act":
      return planAct(intent, rows, ctx);
    case "reply":
      return planReply(intent, rows, ctx);
    case "compose":
      return planCompose(intent);
    case "forward":
      return planForward(intent, rows, ctx);
    case "revise":
      return { kind: "revise", title: "Change the text", instruction: intent.instruction };
    case "undo":
      return { kind: "undo", title: "Undo the last change" };
    case "send":
      return {
        kind: "send",
        title:
          intent.at === null
            ? "Press Send when it is ready."
            : `Press Send to have it go out ${onPhrase(intent.at, ctx.now, ctx.timeZone)}.`,
        at: intent.at,
      };
    case "navigate":
      return { ...intent, title: intent.label?.name ?? PLACE_TITLES[intent.to] };
    case "find": {
      if (!intent.sentence) return { kind: "nothing", title: "Say what to do, or what to find." };
      const { query, explanation } = await toQuery(intent.sentence, ctx);
      try {
        const s = parseSelection(intent.sentence, ctx);
        const hits = ctx.search
          ? [...(await ctx.search(query))]
          : rows.filter((r) => selects(s, r, ctx.myEmails));
        const n = hits.length;
        const title =
          n === 0
            ? `Nothing found for “${intent.sentence}”.`
            : `${capitalize(countOf(n, "conversation", "conversations"))} for “${intent.sentence}”.`;
        return { kind: "find", title, query, explanation, rows: hits, guess: intent.guess };
      } catch {
        return SEARCH_FAILED;
      }
    }
  }
}
