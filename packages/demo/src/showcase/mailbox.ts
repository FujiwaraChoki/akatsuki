// Turns the written conversations into the rows, messages and bodies the store holds. A conversation's id is its
// thread id ("ravi-portfolio"), and its messages are "ravi-portfolio.0", "ravi-portfolio.1", …
import { SYS } from "@akatsuki/mail-model";
import type { Avatar } from "@akatsuki/wire";
import { mockAccount, mockLabels, splitFor } from "../classic/data.ts";
import type { DemoPart, Seed, SeedThread, SessionAccount } from "../scenario.ts";
import { base64Size, escapeHtml, htmlToText, oneLine, utf8Length } from "../text.ts";
import type {
  LabelView,
  MailAccountView,
  MessageBody,
  MessageId,
  MessageMeta,
  SplitView,
  ThreadId,
  ThreadRow,
} from "../types.ts";
import { DONE_REPLIES, firstReply } from "./done.ts";
import { type Conversation, type Letter, zurich } from "./dsl.ts";
import { FILES } from "./files.ts";
import { IMAGES } from "./images.ts";
import { OLDER } from "./older.ts";
import {
  HOME_EMAIL,
  PEOPLE,
  type PersonKey,
  SAMI,
  SENDERS,
  type SenderKey,
  VIPS,
  WITH_PHOTO,
  WORK_EMAIL,
} from "./people.ts";
import { TODAY } from "./today.ts";

const emailOf = (key: PersonKey | SenderKey) =>
  key in PEOPLE ? PEOPLE[key as PersonKey] : SENDERS[key as SenderKey];
export const isOrganisation = (key: Letter["from"]): key is SenderKey => key in SENDERS;

export const VIP_EMAILS: ReadonlySet<string> = new Set(VIPS.map((k) => PEOPLE[k].email));

/** The same mailbox after the morning's work: everything that was asked is answered and archived. */
export const DONE: Conversation[] = TODAY.map((c) => {
  const at = DONE_REPLIES[c.id];
  if (at)
    return {
      ...c,
      letters: [...c.letters, { from: "me", at, text: firstReply(c) }],
      at: ["archive"],
      unread: false,
    };
  return c.category === "personal" ? { ...c, at: ["archive"], unread: false } : c;
});

export interface Mailbox {
  conversations: readonly Conversation[];
  byId: ReadonlyMap<string, Conversation>;
}

const mailboxOf = (today: Conversation[]): Mailbox => {
  const conversations = [...today, ...OLDER];
  return { conversations, byId: new Map(conversations.map((c) => [c.id, c])) };
};
export const READY_MAILBOX = mailboxOf(TODAY);
export const DONE_MAILBOX = mailboxOf(DONE);

/** The plain text of a letter, however it was written. */
export function letterText(l: Letter): string {
  return l.text ?? htmlToText(l.html ?? "");
}

const LABELS: Record<1 | 2, readonly string[]> = {
  1: ["Clients", "Contracts", "Receipts", "Travel"],
  2: ["Family", "Flat", "Travel"],
};

const SPLITS: SplitView[] = [
  {
    _id: "splitvip" as never,
    _creationTime: 0,
    name: "Close to me",
    order: 0,
    rule: { match: "all", conds: [{ f: "vip", eq: true }] },
    showCount: true,
    labelKey: "split:splitvip",
  },
  {
    _id: "splitread" as never,
    _creationTime: 0,
    name: "To read",
    order: 1,
    rule: { match: "all", conds: [{ f: "triage", category: "newsletters" }] },
    showCount: false,
    labelKey: "split:splitread",
  },
];

/** Which half of the mailbox a connected address opens; any other address gets the half that is left. */
function halves(accounts: readonly SessionAccount[]): (1 | 2 | null)[] {
  const out = accounts.map((a) => (a.email === WORK_EMAIL ? 1 : a.email === HOME_EMAIL ? 2 : null)) as (
    | 1
    | 2
    | null
  )[];
  return out.map((half, i) => {
    if (half) return half;
    const free = ([1, 2] as const).find((h) => !out.includes(h)) ?? null;
    out[i] = free;
    return free;
  });
}

function accountOf(n: number, a: SessionAccount, now: number): MailAccountView {
  return {
    ...mockAccount(n, a.provider, a.email, now),
    displayName: a.email === HOME_EMAIL ? "Home" : "Northlight",
    grantedScopes: ["contacts", "other_contacts"],
  } as MailAccountView;
}

export function buildShowcase(box: Mailbox, accounts: readonly SessionAccount[], now: number): Seed {
  const views = accounts.map((a, i) => accountOf(i + 1, a, now));
  const parts = halves(accounts);
  const labels: LabelView[] = views.flatMap((v, i) => mockLabels(v, LABELS[parts[i] ?? 2]));
  const threads: SeedThread[] = [];
  views.forEach((account, i) => {
    const own = labels.filter((l) => l.accountId === account._id);
    for (const c of box.conversations) if (c.account === parts[i]) threads.push(threadOf(c, account, own));
  });
  return { accounts: views, labels, splits: SPLITS, threads };
}

function threadOf(c: Conversation, account: MailAccountView, labels: readonly LabelView[]): SeedThread {
  const me = { name: SAMI, email: account.email };
  const others = [...new Set(c.letters.map((l) => l.from).filter((f) => f !== "me"))].map(emailOf);
  const at = new Set(c.at ?? ["archive"]);
  const keys = new Set<string>();
  for (const place of at) {
    if (place !== "archive") keys.add(`sys:${place}`);
    else {
      const folder = labels.find((l) => l.role === "archive");
      if (folder) keys.add(folder.labelKey);
    }
  }
  const draft = at.has("drafts");
  if (!draft && c.letters.some((l) => l.from === "me")) keys.add(SYS.sent);
  if (c.unread) keys.add(SYS.unread);
  for (const name of c.labels ?? []) {
    const label = labels.find((l) => l.name === name);
    if (label) keys.add(label.labelKey);
  }
  const bulk = c.letters.every((l) => isOrganisation(l.from));
  const last = c.letters.length - 1;
  const messages = c.letters.map((l, m): MessageMeta => {
    const mine = l.from === "me";
    const from = mine ? { ...me, ...(l.as && { email: l.as }) } : emailOf(l.from as PersonKey);
    const to = l.to
      ? l.to.map((k) => (k === "me" ? me : PEOPLE[k]))
      : mine
        ? others.length > 0
          ? others
          : []
        : [me];
    const date = zurich(l.at);
    const unread = !!c.unread && m === last;
    return {
      _id: `${c.id}.${m}` as MessageId,
      _creationTime: date,
      accountId: account._id,
      threadId: c.id as ThreadId,
      providerMessageId: `${c.id}-${m}`,
      rfcMessageId: `${c.id}.${m}@${from.email.split("@")[1]}`,
      ...(m > 0 && { inReplyTo: `${c.id}.${m - 1}` }),
      references: [],
      from,
      to,
      cc: (l.cc ?? []).map((k) => PEOPLE[k]),
      bcc: [],
      replyTo: [],
      subject: m === 0 ? c.subject : `Re: ${c.subject}`,
      // Whole words, as providers cut them.
      snippet: `${oneLine(letterText(l))} `.slice(0, 201).replace(/\s+\S*$/, ""),
      date,
      labelKeys: [...keys].filter((k) => k !== SYS.unread || unread).sort(),
      isUnread: unread,
      isDraft: draft && m === last,
      isOutbound: mine,
      hasAttachments: (l.files ?? []).length > 0,
      ...(bulk &&
        c.category !== "receipts" &&
        c.category !== "calendar" && { listId: `<${from.email.split("@")[1]}>` }),
    } as MessageMeta;
  });
  const newest = messages[last]!;
  const people = new Map<string, { name?: string; email: string }>();
  for (const m of messages)
    for (const p of [...(m.from ? [m.from] : []), ...m.to, ...m.cc])
      if (p.email !== me.email && !people.has(p.email)) people.set(p.email, p);
  const row: ThreadRow = {
    _id: c.id as ThreadId,
    accountId: account._id,
    subject: c.subject,
    snippet: newest.snippet,
    participants: [...people.values(), me],
    ...(newest.from && { lastFrom: newest.from }),
    lastMessageAt: newest.date,
    sortAt: newest.date,
    messageCount: messages.length,
    unreadCount: c.unread ? 1 : 0,
    draftCount: draft ? 1 : 0,
    hasAttachments: messages.some((m) => m.hasAttachments),
    isBulk: bulk,
    labelKeys: [...keys].sort(),
    pendingOpCount: 0,
    triage: { category: c.category, needsReply: !!c.asks && newest.isOutbound === false },
    ...(c.until && { snoozedUntil: zurich(c.until) }),
  };
  row.split = splitFor(row, SPLITS, VIP_EMAILS);
  return { row, messages };
}

// ───────────── bodies ─────────────

const paragraphs = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const two = (n: number) => String(n).padStart(2, "0");

/** "On Fri, 18 Dec 2026 at 16:20, Sami Brandt wrote:" */
function quoteLine(l: Letter): string {
  const d = new Date(zurich(l.at) + 3_600_000);
  const who = l.from === "me" ? SAMI : emailOf(l.from).name;
  return `On ${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} Dec ${d.getUTCFullYear()} at ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}, ${who} wrote:`;
}

/** The letter a message id stands for. */
export function letterOf(box: Mailbox, messageId: string): { c: Conversation; l: Letter; n: number } | null {
  const cut = messageId.lastIndexOf(".");
  const c = box.byId.get(messageId.slice(0, cut));
  const n = Number(messageId.slice(cut + 1));
  const l = c?.letters[n];
  return c && l ? { c, l, n } : null;
}

const UNSUBSCRIBES = new Set(["newsletters", "promotions"]);

export function showcaseBody(box: Mailbox, m: MessageMeta): MessageBody {
  const found = letterOf(box, m._id);
  const letter: Letter = found?.l ?? { from: "me", at: "23 09:00", text: m.snippet };
  const visibleText = letterText(letter);
  const visibleHtml = letter.html ?? paragraphs(visibleText);
  const before = letter.quotes && found && found.n > 0 ? found.c.letters[found.n - 1]! : null;
  let html = visibleHtml;
  let text = visibleText;
  if (before) {
    const quoted = letterText(before);
    html += `<div><p>${escapeHtml(quoteLine(before))}</p><blockquote>${paragraphs(quoted)}</blockquote></div>`;
    text += `\n\n${quoteLine(before)}\n${quoted.replace(/^/gm, "> ")}`;
  }
  const spam = found?.c.at?.includes("spam");
  const pass = spam ? "fail" : "pass";
  return {
    messageId: m._id,
    providerMessageId: m.providerMessageId,
    sanitizerVersion: 1,
    html,
    text,
    quoted: {
      htmlStart: before ? utf8Length(visibleHtml) : null,
      textStart: before ? utf8Length(`${visibleText}\n\n`) : null,
    },
    attachments: (letter.files ?? []).map((key, i) => {
      const f = FILES[key];
      return {
        partId: String(i + 2),
        filename: f.filename,
        mimeType: f.mimeType,
        size: base64Size(f.base64),
        inline: false,
      };
    }),
    remoteImageCount: (html.match(/data-akatsuki-src=/g) ?? []).length,
    trackersRemoved: found && UNSUBSCRIBES.has(found.c.category) ? 1 : 0,
    headers: {
      to: m.to,
      cc: m.cc,
      replyTo: m.replyTo,
      listUnsubscribe:
        found && UNSUBSCRIBES.has(found.c.category)
          ? { http: `https://${m.from?.email.split("@")[1]}/unsubscribe`, oneClick: true }
          : null,
      auth: m.isOutbound ? null : { spf: pass, dkim: pass, dmarc: pass },
    },
  };
}

export function showcasePart(box: Mailbox, messageId: string, partId: string): DemoPart {
  const key = letterOf(box, messageId)?.l.files?.[Number(partId) - 2];
  return key ? FILES[key] : { filename: "attachment", mimeType: "application/octet-stream", base64: "" };
}

/** Everything a search looks at, file and label names included. */
export function showcaseSearchText(box: Mailbox, threadId: string): string {
  const c = box.byId.get(threadId);
  if (!c) return "";
  const files = c.letters.flatMap((l) => (l.files ?? []).map((f) => FILES[f].filename));
  return [...c.letters.map(letterText), ...files, ...(c.labels ?? [])].join("\n");
}

const PHOTOS = new Map(WITH_PHOTO.map((k) => [PEOPLE[k].email, IMAGES[k as "mara" | "ravi" | "aiko"]]));
const LOGOS = new Map([
  [SENDERS.margins.email, IMAGES.logoMargins],
  [SENDERS.rail.email, IMAGES.logoRail],
  [SENDERS.boardwalk.email, IMAGES.logoBoardwalk],
  [SENDERS.harbour.email, IMAGES.logoHarbour],
]);

export function showcaseAvatars(emails: string[], contactPhotos: boolean): Record<string, Avatar | null> {
  return Object.fromEntries(
    emails.map((e) => {
      const email = e.trim().toLowerCase();
      const photo = contactPhotos ? PHOTOS.get(email) : undefined;
      const logo = LOGOS.get(email);
      return [e, photo ? { kind: "photo", url: photo } : logo ? { kind: "logo", url: logo } : null];
    }),
  );
}
