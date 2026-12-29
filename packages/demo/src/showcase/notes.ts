// What Akatsuki has learned about Sami and his people: the answer of `learn`, and the facts a new letter may use.
import { PEOPLE, type PersonKey } from "./people.ts";

export const ABOUT =
  "Sami Brandt runs Northlight Studio, a small design studio in Zurich, with Priya Nair, Tomas Novak and Noah Becker. The studio designs websites, apps and books for clients such as Kumo Travel, Halden Press, Brightwater Cooperative and the Museum of Paper. He writes in English with clients and family, and in German with his accountant.";

export const VOICE =
  'Greets by first name ("Hi Ravi,") and signs with "Best, Sami"; family and friends get only "Sami". Short paragraphs of one to three sentences. Answers the question first, then gives one reason. Friendly and direct, a little dry, never effusive. Says thank you once. No exclamation marks, no emoji. More formal with the museum ("Dear Clara,") and in German ("Guten Morgen Frau Lang").';

export const NOTES: Partial<Record<PersonKey, string>> = {
  ravi: "Partner at Larkfield Capital, invests in small companies. First names, short and friendly.",
  ines: "Contracts at Halden Press. Polite and precise, first names.",
  lena: "Leads the new website at Brightwater Cooperative in Basel. First names, warm.",
  aiko: "Product lead at Kumo Travel, client since the spring. Short messages, first names.",
  tomas: "Developer at Northlight Studio, works on the Kumo app. Very short messages.",
  noah: "Designer at Northlight Studio, works on the museum guide.",
  priya: "Designer and researcher at Northlight Studio. Vegetarian.",
  jun: "Illustrator, draws the Small Histories covers. Direct and playful.",
  clara: 'Curator at the Museum of Paper, client for the visitor guide. Addressed as "Dear Clara".',
  petra: 'Accountant at Lang Treuhand. Formal, German, addressed as "Frau Lang".',
  hanna: "Designer, starts working on her own in February. Friend from the agency years.",
  oskar: "Runs the Form and Field conference in Copenhagen.",
  mara: "His sister. Signs only with his first name, jokes with her.",
  ruth: 'His mother. Addressed as "Mum".',
  sofia: "Friend, part of the hut weekend.",
  kwame: "Close friend. Lunches in the city, very short messages.",
  nils: "Friend, organises the hut weekend.",
  albrecht: 'Landlord. Formal, addressed as "Mr Albrecht".',
};

export const FACTS = [
  "The studio is closed from 24 December to 3 January.",
  "The museum guide opens with the exhibition on 9 April 2027.",
  "Priya is away from 15 to 26 February.",
  "He is in Lisbon from 11 to 15 February.",
  "Invoices go out through Ledgerly and are payable within 30 days.",
];

/** Who someone is, for an introduction. */
export const WHO: Partial<Record<PersonKey, string>> = {
  ravi: "is a partner at Larkfield Capital and spends a lot of time with small companies that need better design",
  lena: "leads the new website at Brightwater Cooperative in Basel",
  aiko: "looks after the product at Kumo Travel",
  tomas: "is the developer in our studio",
  noah: "is a designer in our studio and is working on a guide for the Museum of Paper",
  priya: "is a designer and researcher in our studio",
  jun: "is an illustrator, and draws the covers for a series we are designing",
  clara: "is a curator at the Museum of Paper",
  hanna:
    "has led design teams for years and starts working on her own in February, mostly on reviews and teaching",
  oskar: "runs the Form and Field conference in Copenhagen",
  ines: "looks after contracts at Halden Press",
};

export const learned = () => ({
  about: ABOUT,
  voice: VOICE,
  people: Object.entries(NOTES).map(([k, note]) => ({ email: PEOPLE[k as PersonKey].email, note })),
  facts: FACTS,
});
