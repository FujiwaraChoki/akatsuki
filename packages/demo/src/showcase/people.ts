// Everyone in the showcase. Fictional people and companies on reserved example domains.
import type { Addr } from "@akatsuki/mail-model";

export const WORK_EMAIL = "sami@northlight.example.com";
export const HOME_EMAIL = "sami.brandt@example.org";
export const HELLO_EMAIL = "hello@northlight.example.com";
export const SAMI = "Sami Brandt";

const who = <T extends Record<string, readonly [name: string, email: string]>>(t: T) =>
  Object.fromEntries(Object.entries(t).map(([k, [name, email]]) => [k, { name, email }])) as {
    [K in keyof T]: Addr & { name: string };
  };

export const PEOPLE = who({
  // Work
  ravi: ["Ravi Menon", "ravi@larkfield.example.com"],
  ines: ["Ines Duarte", "ines.duarte@haldenpress.example.com"],
  lena: ["Lena Fischer", "lena.fischer@brightwater.example.org"],
  aiko: ["Aiko Sato", "aiko.sato@kumo.example.net"],
  tomas: ["Tomas Novak", "tomas@northlight.example.com"],
  noah: ["Noah Becker", "noah@northlight.example.com"],
  priya: ["Priya Nair", "priya@northlight.example.com"],
  jun: ["Jun Tanaka", "jun@juntanaka.example.net"],
  clara: ["Clara Weiss", "clara.weiss@papermuseum.example.org"],
  petra: ["Petra Lang", "petra.lang@langtreuhand.example.com"],
  hanna: ["Hanna Keller", "hanna.keller@example.net"],
  oskar: ["Oskar Lind", "oskar@formandfield.example.org"],
  marta: ["Marta Kowalski", "marta@blockdruck.example.com"],
  elif: ["Elif Aydin", "elif.aydin@example.net"],
  daniel: ["Daniel Roth", "daniel.roth@haldenpress.example.com"],
  // Home
  mara: ["Mara Brandt", "mara.brandt@example.net"],
  ruth: ["Ruth Brandt", "ruth.brandt@example.net"],
  sofia: ["Sofia Rossi", "sofia.rossi@example.net"],
  kwame: ["Kwame Mensah", "kwame.mensah@example.net"],
  albrecht: ["Stefan Albrecht", "s.albrecht@albrecht-homes.example.com"],
  nils: ["Nils Baumann", "nils.baumann@example.net"],
  vera: ["Vera Huber", "vera.huber@example.net"],
});
export type PersonKey = keyof typeof PEOPLE;

/** Organisations that write by themselves. */
export const SENDERS = who({
  margins: ["Margins", "letters@margins.example.com"],
  onfoot: ["Zurich on Foot", "hello@zurichonfoot.example.org"],
  typereport: ["The Type Report", "report@typereport.example.net"],
  daybreak: ["Daybreak Briefing", "briefing@daybreak.example.com"],
  practice: ["Studio Practice", "notes@studiopractice.example.org"],
  kitchen: ["Field Kitchen", "letter@fieldkitchen.example.net"],
  rail: ["Alpine Rail", "tickets@alpinerail.example.com"],
  harbour: ["Harbour Cloud", "billing@harbourcloud.example.net"],
  boardwalk: ["Boardwalk", "notifications@boardwalk.example.com"],
  ledgerly: ["Ledgerly", "notifications@ledgerly.example.net"],
  parcel: ["Swiftparcel", "updates@swiftparcel.example.org"],
  airline: ["Northwind Air", "bookings@northwindair.example.com"],
  hotel: ["Hotel Miradouro", "reservas@miradouro.example.net"],
  calendar: ["Calendar", "invites@calendar.example.org"],
  bookshop: ["Paper Lantern Books", "orders@paperlantern.example.com"],
  insurance: ["Limmat Insurance", "service@limmatinsurance.example.com"],
  outdoor: ["Ridgeline Outdoor", "offers@ridgeline.example.net"],
  opera: ["Seefeld Playhouse", "programme@seefeldplayhouse.example.org"],
  prize: ["Rewards Department", "claims@reward-centre.example.net"],
  seo: ["Growth Team", "growth@rank-booster.example.net"],
  bank: ["Account Security", "verify@secure-notice.example.net"],
});
export type SenderKey = keyof typeof SENDERS;

/** Photos in the contacts of the demo accounts. */
export const WITH_PHOTO: readonly PersonKey[] = ["mara", "ravi", "aiko"];
/** Senders whose domain has a logo. */
export const WITH_LOGO: readonly SenderKey[] = ["margins", "rail", "boardwalk", "harbour"];
export const VIPS: readonly PersonKey[] = ["mara", "ravi"];
