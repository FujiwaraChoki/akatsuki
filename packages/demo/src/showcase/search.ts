// `nl_search` of the showcase: a sentence becomes a query in the product's own grammar, with a line that says what
// it finds. The usual phrasings are written out; anything else is read word by word.
import { PEOPLE, type PersonKey, SENDERS, type SenderKey } from "./people.ts";

export interface SearchAnswer {
  query: string;
  explanation: string;
}

/** Phrasings with their own answer. The first match wins. */
const KNOWN: readonly (readonly [RegExp, SearchAnswer])[] = [
  [
    /(?:halden|ines)\b.*\b(?:contract|agreement)|\b(?:contract|agreement)\b.*\b(?:halden|ines)\b/i,
    {
      query: "from:ines label:Contracts",
      explanation: "Mail with Ines Duarte that has the label Contracts.",
    },
  ],
  [
    /\b(?:tickets?|train)\b.*\b(?:basel|kickoff)\b/i,
    { query: "from:alpinerail basel", explanation: "Alpine Rail tickets that mention Basel." },
  ],
  [
    /\b(?:lisbon|flight|holiday booking|trip in february)\b/i,
    { query: "label:Travel lisbon", explanation: "Bookings for Lisbon: the flight and the hotel." },
  ],
  [
    /\b(?:who|what|which)\b.*\b(?:wait\w*|answer|owe|reply|respond)\b|\bneeds? (?:an? )?(?:answer|reply)\b|\bunanswered\b|\bwaiting (?:for|on) me\b/i,
    {
      query: "in:inbox is:needs_reply",
      explanation: "Conversations in the inbox where someone waits for your answer.",
    },
  ],
  [
    /\bwhat did i (?:send|write)\b.*\b(?:petra|accountant|vat|tax)\b|\b(?:vat|mwst|tax)\b/i,
    { query: "from:petra", explanation: "Mail with your accountant, Petra Lang." },
  ],
  [
    /\bphotos?\b|\bpictures?\b/i,
    { query: "from:sofia has:attachment", explanation: "Mail from Sofia Rossi with photos attached." },
  ],
  [
    /\b(?:recipe|cinnamon|grandma'?s stars)\b/i,
    { query: "from:ruth recipe", explanation: "The recipe your mother sent you." },
  ],
  [
    /\b(?:lease|rent|landlord|flat)\b/i,
    { query: "label:Flat from:albrecht", explanation: "Mail from your landlord with the label Flat." },
  ],
  [
    /\bpaid\b.*\binvoices?\b|\binvoices?\b.*\b(?:paid|pay)\b/i,
    {
      query: "from:ledgerly subject:paid",
      explanation: "Notes from Ledgerly about invoices that were paid.",
    },
  ],
  [
    /\bnewsletters?\b.*\b(?:today|this morning)\b|\b(?:today'?s|this morning'?s) newsletters?\b/i,
    { query: "category:newsletters newer_than:1d", explanation: "Newsletters that arrived in the last day." },
  ],
];

const NOISE =
  /\b(?:show|find|search|get|give|list|look|open|see|please|can|could|you|me|my|i|all|any|every|everything|the|a|an|for|of|that|which|with|and|or|is|are|was|were|has|have|had|did|do|does|mail|mails|email|emails|message|messages|letter|letters|conversation|conversations|thread|threads|about|from|to|by|in|on|at|where|what|when|who|there|sent|send|wrote|got|received|still|again|some|something|one|ones|it|we|our|us|said|says|talked|need)\b/gi;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const DAY = 86_400_000;
const MONTHS = "january february march april may june july august september october november december".split(
  " ",
);

const nameWord = (name: string) => name.split(" ")[0]!.toLowerCase();

/** Whom the sentence names: a person by first or full name, or an organisation. */
function named(s: string): { value: string; name: string } | null {
  for (const key of Object.keys(PEOPLE) as PersonKey[]) {
    const p = PEOPLE[key];
    if (new RegExp(`\\b${nameWord(p.name)}(?:'s)?\\b`, "i").test(s))
      return { value: nameWord(p.name), name: p.name };
  }
  for (const [word, key] of [
    ["mum", "ruth"],
    ["mother", "ruth"],
    ["sister", "mara"],
    ["accountant", "petra"],
  ] as const)
    if (new RegExp(`\\b${word}(?:'s)?\\b`, "i").test(s))
      return { value: nameWord(PEOPLE[key].name), name: PEOPLE[key].name };
  for (const key of Object.keys(SENDERS) as SenderKey[]) {
    const o = SENDERS[key];
    if (s.toLowerCase().includes(o.name.toLowerCase()))
      return { value: o.email.split("@")[1]!, name: o.name };
  }
  for (const [word, email] of [
    ["kumo", PEOPLE.aiko.email],
    ["brightwater", PEOPLE.lena.email],
    ["halden", PEOPLE.ines.email],
    ["larkfield", PEOPLE.ravi.email],
    ["museum", PEOPLE.clara.email],
  ] as const)
    if (new RegExp(`\\bfrom (?:the )?${word}\\b`, "i").test(s))
      return { value: email.split("@")[1]!, name: word.charAt(0).toUpperCase() + word.slice(1) };
  return null;
}

export function searchFor(vars: Record<string, unknown>): SearchAnswer {
  const asked = String(vars.query ?? "")
    .replace(/[’‘]/g, "'")
    .trim();
  for (const [re, answer] of KNOWN) if (re.test(asked)) return answer;

  const terms: string[] = [];
  const said: string[] = [];
  let subject = "Mail";
  let rest = ` ${asked.replace(/[?!.,;:"“”]/g, " ")} `;
  const eat = (re: RegExp) => {
    const m = re.exec(rest);
    if (m) rest = rest.replace(m[0], " ");
    return m;
  };

  if (eat(/\bunread\b|\bnot (?:yet )?read\b|\bhaven't (?:yet )?read\b/i)) {
    terms.push("is:unread");
    subject = "Unread mail";
  }
  if (eat(/\bstarred\b|\bwith (?:a )?stars?\b/i)) {
    terms.push("is:starred");
    subject = subject === "Mail" ? "Starred mail" : `${subject} with a star`;
  }
  if (eat(/\bsnoozed\b|\bset aside\b/i)) {
    terms.push("is:snoozed");
    said.push("that is set aside");
  }
  for (const [re, category, word] of [
    [/\bnewsletters?\b/i, "newsletters", "Newsletters"],
    [/\breceipts?\b|\bpurchases?\b/i, "receipts", "Receipts"],
    [/\bnotifications?\b/i, "notifications", "Notifications"],
    [/\binvitations?\b|\bappointments?\b/i, "calendar", "Invitations and appointments"],
    [/\b(?:offers|promotions?|adverts?|advertising)\b/i, "promotions", "Offers"],
  ] as const) {
    if (!eat(re)) continue;
    terms.push(`category:${category}`);
    subject = subject === "Mail" ? word : `${word}, ${subject.toLowerCase().replace(/ mail\b/, "")}`;
    break;
  }

  const sent =
    /\b(?:i|we) (?:sent|wrote|told|promised|asked)\b|\bmy (?:mail|letter|message|reply|answer)s? to\b|\bsent mail\b/i.test(
      asked,
    );
  const person = named(asked);
  if (person) {
    const to = sent || /\bto \w+/i.test(asked);
    terms.push(`${to ? "to" : "from"}:${person.value}`);
    said.push(`${to ? "with" : "from"} ${person.name}`);
    const words = [
      ...person.name.split(" "),
      "mum",
      "mother",
      "sister",
      "accountant",
      "kumo",
      "brightwater",
      "halden",
      "larkfield",
      "museum",
    ];
    rest = rest.replace(new RegExp(`\\b(?:${words.join("|")})(?:'s)?\\b`, "gi"), " ");
  }
  if (sent) {
    terms.push("in:sent");
    if (!person) subject = "Mail you sent";
  }
  if (eat(/\b(?:attachments?|attached|files?|documents?)\b/i)) {
    terms.push("has:attachment");
    said.push("with an attachment");
  } else {
    const pdf = eat(/\b(?:pdfs?|spreadsheets?|excel)\b/i);
    if (pdf) {
      const ext = /pdf/i.test(pdf[0]) ? "pdf" : "xlsx";
      terms.push(`filename:${ext}`);
      said.push(ext === "pdf" ? "with a PDF" : "with a spreadsheet");
    }
  }

  const labels = String(vars.labels ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const label = labels.find((l) => new RegExp(`\\b${l.replace(/[^\p{L}\d ]/gu, ".")}\\b`, "iu").test(rest));
  if (label && !terms.some((t) => t === `category:${label.toLowerCase()}`)) {
    eat(new RegExp(`\\b(?:label(?:led)? )?${label.replace(/[^\p{L}\d ]/gu, ".")}\\b`, "iu"));
    terms.push(/\s/.test(label) ? `label:"${label}"` : `label:${label}`);
    said.push(`with the label ${label}`);
  }

  const today = Date.parse(
    `${/^\d{4}-\d\d-\d\d$/.test(String(vars.today)) ? vars.today : "2026-12-23"}T00:00:00Z`,
  );
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
  const days = eat(/\b(?:last|past) (\d+) days?\b/i);
  if (days) {
    terms.push(`newer_than:${days[1]}d`);
    said.push(`from the last ${days[1]} days`);
  } else if (eat(/\btoday\b|\bthis morning\b/i)) {
    terms.push(`after:${iso(today)}`);
    said.push("from today");
  } else if (eat(/\byesterday\b/i)) {
    terms.push(`after:${iso(today - DAY)} before:${iso(today)}`);
    said.push("from yesterday");
  } else if (eat(/\blast week\b/i)) {
    terms.push(`after:${iso(monday - 7 * DAY)} before:${iso(monday)}`);
    said.push("from last week");
  } else if (eat(/\bthis week\b/i)) {
    terms.push(`after:${iso(monday)}`);
    said.push("from this week");
  } else if (eat(/\bthis month\b/i)) {
    terms.push(`after:${iso(today).slice(0, 8)}01`);
    said.push("from this month");
  } else {
    const month = eat(new RegExp(`\\b(?:in|from|since) (${MONTHS.join("|")})\\b`, "i"));
    if (month) {
      const m = MONTHS.indexOf(month[1]!.toLowerCase());
      const now = new Date(today);
      const year = now.getUTCFullYear() - (m > now.getUTCMonth() ? 1 : 0);
      const start = Date.UTC(year, m, 1);
      const since = /since/i.test(month[0]);
      const name = month[1]!.charAt(0).toUpperCase() + month[1]!.slice(1).toLowerCase();
      terms.push(`after:${iso(start)}${since ? "" : ` before:${iso(Date.UTC(year, m + 1, 1))}`}`);
      said.push(`${since ? "since" : "from"} ${name}`);
    }
  }

  const words = rest
    .replace(NOISE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w.length > 1);
  terms.push(...words);
  if (words.length > 0)
    said.push(
      `that ${/s$/.test(subject) ? "mention" : "mentions"} ${words.map((w) => `“${w}”`).join(" and ")}`,
    );
  if (terms.length === 0) return { query: asked, explanation: "Mail that contains these words." };
  return { query: terms.join(" "), explanation: `${[subject, ...said].join(" ")}.` };
}
