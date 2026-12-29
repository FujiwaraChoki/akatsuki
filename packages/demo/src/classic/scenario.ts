import type { Scenario } from "../scenario.ts";
import { cannedObject, cannedText } from "./ai.ts";
import { mockAvatars } from "./avatars.ts";
import { buildSeed, mockAccount, mockBody, VIP_SENDERS } from "./data.ts";

export const classicScenario: Scenario = {
  name: "classic",
  user: { name: "You", email: "you@example.com" },
  accounts: [
    { provider: "gmail", email: "you@example.com" },
    { provider: "imap", email: "you@example.org" },
  ],
  connectAs: { google: "you@example.com", microsoft: "you@example.net" },
  vips: VIP_SENDERS,
  signatureHtml: () => "<p>You<br>Sent with Akatsuki</p>",
  seed: (accounts, now) =>
    buildSeed(
      accounts.map((a, i) => mockAccount(i + 1, a.provider, a.email, now)),
      now,
    ),
  body: mockBody,
  part: () => ({ filename: "notes.pdf", mimeType: "application/pdf", base64: "JVBERi0xLjQgbW9jaw==" }),
  avatars: mockAvatars,
  ai: {
    text: cannedText,
    object: cannedObject,
    transcript: () => "Thanks for sending this over. I will take a look tomorrow morning.",
    pace: { start: 0, word: 8, objectWord: 0, transcribe: 120 },
  },
};
