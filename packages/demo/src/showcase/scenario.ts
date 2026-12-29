// The showcase as a `Scenario`: Sami Brandt, two accounts, Wednesday 23 December 2026, 09:12 in Zurich.
import { SYS } from "@akatsuki/mail-model";
import type { DraftContent } from "@akatsuki/wire";
import type { Scenario } from "../scenario.ts";
import type { MockStore } from "../store.ts";
import type { AiSettingsView, IdentityView, RuleView, SnippetView } from "../types.ts";
import { showcaseAi } from "./ai.ts";
import { DAY, SHOWCASE_NOW, zurich } from "./dsl.ts";
import {
  buildShowcase,
  DONE_MAILBOX,
  letterText,
  type Mailbox,
  READY_MAILBOX,
  showcaseAvatars,
  showcaseBody,
  showcasePart,
  showcaseSearchText,
  VIP_EMAILS,
} from "./mailbox.ts";
import { HELLO_EMAIL, HOME_EMAIL, PEOPLE, type PersonKey, SAMI, SENDERS, WORK_EMAIL } from "./people.ts";

/** Consent given, everything automatic on, Akatsuki's own AI: how the showcase usually starts. */
export function showcaseAiSettings(enabled = true, now = SHOWCASE_NOW): AiSettingsView {
  return {
    _id: "ais1" as never,
    _creationTime: now - 40 * DAY,
    profiles: [
      {
        profileId: "5f0c4d0e-6f5b-4d43-9a51-7f1f2f1d0a01",
        label: "Akatsuki",
        kind: "akatsuki",
        models: {},
        keyOnDevices: [],
      },
    ],
    routes: [{ feature: "default", profileId: "5f0c4d0e-6f5b-4d43-9a51-7f1f2f1d0a01", enabled }],
    consent: {
      grantedAt: now - 40 * DAY,
      version: 2,
      autoTriage: true,
      syncVoiceProfile: false,
      proactive: true,
    },
    updatedAt: now - 40 * DAY,
  };
}

const RULES: Omit<RuleView, "_id" | "_creationTime">[] = [
  {
    name: "Receipts out of the inbox after a trip",
    enabled: true,
    order: 0,
    rule: {
      match: "all",
      conds: [
        { f: "from_domain", eq: "alpinerail.example.com" },
        { f: "subject_contains", text: "receipt" },
      ],
    },
    actions: [{ kind: "modify", add: [], remove: [SYS.inbox] }],
  },
  {
    name: "Shop offers go to the archive",
    enabled: true,
    order: 1,
    rule: {
      match: "all",
      conds: [
        { f: "triage", category: "promotions" },
        { f: "is_bulk", eq: true },
      ],
    },
    actions: [{ kind: "modify", add: [], remove: [SYS.inbox] }],
  },
  {
    name: "Star mail from Mara",
    enabled: false,
    order: 2,
    rule: { match: "all", conds: [{ f: "from_email", eq: PEOPLE.mara.email }] },
    actions: [{ kind: "modify", add: [SYS.starred], remove: [] }],
  },
];

const SNIPPETS: Omit<SnippetView, "_id" | "_creationTime">[] = [
  {
    name: "Studio address",
    shortcut: "addr",
    bodyHtml:
      "<p>Northlight Studio<br>Idastrasse 14, second floor<br>8003 Zurich</p><p>The bell says Northlight. The lift is slow, the stairs are not.</p>",
    variables: [],
    useCount: 14,
    lastUsedAt: SHOWCASE_NOW - 2 * DAY,
    updatedAt: SHOWCASE_NOW - 60 * DAY,
  },
  {
    name: "Send me the files",
    shortcut: "files",
    bodyHtml:
      "<p>Hi {{first_name}},</p><p>Thank you. Could you send me the original files as well? A link is fine if they are large. If I have them by {{day}}, we keep our date.</p>",
    variables: ["first_name", "day"],
    useCount: 9,
    lastUsedAt: SHOWCASE_NOW - 6 * DAY,
    updatedAt: SHOWCASE_NOW - 45 * DAY,
  },
  {
    name: "Not taking on new work",
    shortcut: "full",
    subject: "Your project",
    bodyHtml:
      "<p>Hi {{first_name}},</p><p>Thank you for thinking of us. We are booked until the end of March and would rather say no now than do it badly.</p><p>If it can wait until April, I would like to hear more.</p>",
    variables: ["first_name"],
    useCount: 4,
    lastUsedAt: SHOWCASE_NOW - 11 * DAY,
    updatedAt: SHOWCASE_NOW - 30 * DAY,
  },
];

const SCHEDULED: { id: string; from: 1 | 2; at: string; to: PersonKey[]; subject: string; text: string }[] = [
  {
    id: "send-mum-birthday",
    from: 2,
    at: "27 08:00",
    to: ["ruth"],
    subject: "Happy birthday",
    text: "Good morning Mum,\n\nHappy birthday. Do not make coffee, we are bringing breakfast at nine, and Mara has the good bread.\n\nThere is also an envelope. It has something to do with clay.\n\nSami",
  },
  {
    id: "send-first-week",
    from: 1,
    at: "2027-01-04 08:00",
    to: ["priya", "tomas", "noah"],
    subject: "The first week",
    text: "Good morning all,\n\nWelcome back. Three things for this week: the Brightwater kickoff in Basel on Tuesday, the last checks before the Kumo launch, and Clara's plan for the test days, which is due on Wednesday.\n\nCoffee at half past nine, I am buying the pastries.\n\nBest,\nSami",
  },
];

const paragraphs = (text: string) =>
  text
    .split("\n\n")
    .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
    .join("");

function setup(store: MockStore) {
  const x = store.extras;
  const accountOf = (email: string) => store.accounts.find((a) => a.email === email);
  const work = accountOf(WORK_EMAIL) ?? store.accounts[0];
  const home = accountOf(HOME_EMAIL) ?? store.accounts.find((a) => a !== work);
  x.clearOutgoing();

  // A second address the studio account may send from.
  if (work?.email === WORK_EMAIL && !x.identities.some((i) => i.email === HELLO_EMAIL))
    x.identities = [
      ...x.identities,
      {
        _id: "idnhello" as never,
        _creationTime: 0,
        accountId: work._id,
        email: HELLO_EMAIL,
        name: "Northlight Studio",
        signatureHtml: "<p>Northlight Studio<br>Idastrasse 14, 8003 Zurich</p>",
        isDefault: false,
      } as IdentityView,
    ];

  x.rules = RULES.map((r, i) => ({
    ...r,
    _id: `rul-show-${i}` as never,
    _creationTime: SHOWCASE_NOW - 50 * DAY,
  }));
  x.snippets = SNIPPETS.map((s, i) => ({
    ...s,
    _id: `snp-show-${i}` as never,
    _creationTime: SHOWCASE_NOW - 90 * DAY,
  }));
  x.devices = [
    { deviceId: "demo-phone", kind: "mobile", name: "Sami's phone", appVersion: "1.4.0", ago: 20 * 60_000 },
    {
      deviceId: "demo-desktop",
      kind: "desktop",
      name: "Studio computer",
      appVersion: "1.4.0",
      ago: 15 * 3_600_000,
    },
  ].map(({ ago, ...d }, i) => ({
    ...d,
    _id: `dev-show-${i}` as never,
    _creationTime: SHOWCASE_NOW - 40 * DAY,
    lastSeenAt: store.now() - ago,
  })) as typeof x.devices;

  for (const { row } of store.threads.values())
    if (row.snoozedUntil)
      store.timers.push({
        _id: `tmr-${row._id}` as never,
        _creationTime: row.lastMessageAt,
        accountId: row.accountId,
        threadId: row._id,
        kind: "snooze",
        fireAt: row.snoozedUntil,
        condition: "always",
        anchorAt: row.lastMessageAt,
        returnUnread: true,
        state: "active",
        createdAt: row.lastMessageAt,
      });
  store.setReminder("clara-brief" as never, zurich("2027-01-06 09:00"), "always", "Plan for the test days");
  store.setReminder("bike-sale" as never, zurich("28 09:00"), "if_no_reply");

  for (const s of SCHEDULED) {
    const account = s.from === 1 ? work : home;
    const at = zurich(s.at);
    if (!account || at <= store.now()) continue;
    const draft: DraftContent = {
      accountId: account._id,
      identityEmail: account.email,
      to: s.to.map((k) => PEOPLE[k]),
      cc: [],
      bcc: [],
      subject: s.subject,
      html: paragraphs(s.text),
      text: s.text,
      attachments: [],
    };
    x.send({
      clientSendId: s.id,
      clientDraftId: `${s.id}-draft`,
      baseVersion: 0,
      draft,
      undoSeconds: 0,
      sendAt: at,
      deviceId: "demo-desktop",
    } as Parameters<typeof x.send>[0]);
    const kept = x.drafts.get(`${s.id}-draft`);
    if (kept) kept.meta = { ...kept.meta, threadId: s.id as never };
  }
}

const scenarioOf = (box: Mailbox): Scenario => ({
  name: "showcase",
  user: { name: SAMI, email: WORK_EMAIL, timezone: "Europe/Zurich" },
  prefs: { contactPhotos: true },
  accounts: [
    { provider: "gmail", email: WORK_EMAIL },
    { provider: "imap", email: HOME_EMAIL },
  ],
  connectAs: { google: WORK_EMAIL, microsoft: HOME_EMAIL },
  vips: VIP_EMAILS,
  signatureHtml: (a) => (a.email === HOME_EMAIL ? "" : "<p>Sami Brandt<br>Northlight Studio, Zurich</p>"),
  seed: (accounts, now) => buildShowcase(box, accounts, now),
  setup,
  body: (m) => showcaseBody(box, m),
  searchText: (id) => showcaseSearchText(box, id),
  part: (messageId, partId) => showcasePart(box, messageId, partId),
  avatars: showcaseAvatars,
  ai: showcaseAi,
});

export const showcaseScenario = scenarioOf(READY_MAILBOX);
/** The same day after the five are answered. */
export const doneScenario = scenarioOf(DONE_MAILBOX);

export { letterText, SENDERS };
