// Photographs every screen of Focus for iPhone on the simulator of the Mac mini, on the demo mailbox.
//
//   scripts/redesign/ios.sh js focus     first, so that the simulator has what is in this checkout
//   node scripts/redesign/shots/focus-ios.mjs <outdir> [--only=home,search] [--theme=light]
//
// Writes <id>-light.png and <id>-dark.png (1206x2622) and shots.json. Every picture is read back (tesseract) and must
// contain the words of its state; a missing word, a blank picture or a JavaScript error ends the run with an error.
// About 5 s per picture. With --only, shots.json keeps the other entries. Needs tesseract and ImageMagick.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const IOS = fileURLToPath(new URL("../ios.sh", import.meta.url));
const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith("--"));
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = flag("only")?.split(",").filter(Boolean);
const themes = flag("theme") ? [flag("theme")] : ["light", "dark"];
if (!out || themes.some((t) => t !== "light" && t !== "dark")) {
  console.error(
    "usage: node scripts/redesign/shots/focus-ios.mjs <outdir> [--only=<ids>] [--theme=light|dark]",
  );
  process.exit(2);
}

/**
 * id, title, caption; `path` with the demo parameters of apps/mobile/ui-focus/README.md, `see` are words that must be on
 * the picture and `not` words that must not. `live` lets the demo stream instead of answering at once, so the moment is
 * tried for at several times; `wait` is seconds before the picture. There is no `command-plan`: Focus has no command
 * line on the phone.
 */
const SHOTS = [
  {
    id: "signin",
    title: "Sign in",
    caption: "One question and one field, with Google and Microsoft as the quieter way in.",
    path: "/sign-in?demo=signedout",
    see: ["What is your email address", "Google", "Microsoft"],
    wait: 3.5,
  },
  {
    id: "signin-code",
    title: "The code",
    caption: "The same paper asks for the six digits, above the keyboard, and signs in on the last one.",
    path: "/sign-in?demo=signedout&show=code",
    see: ["What is the code", "you@example.com"],
    wait: 5,
  },
  {
    id: "onboarding-connect",
    title: "Where is your mail?",
    caption: "Setup begins with the mailbox: three choices where the thumb is.",
    path: "/?demo=onboarding",
    see: ["Where is your mail", "Gmail", "Another provider"],
    wait: 3.5,
  },
  {
    id: "onboarding-imap",
    title: "Any other mailbox",
    caption: "An address and a password; the servers are looked up and only shown when asked for.",
    path: "/?demo=onboarding&show=imap",
    see: ["Which mailbox is it", "Password", "Connect"],
    wait: 5,
  },
  {
    id: "onboarding-ai",
    title: "Shall it write?",
    caption: "What is read and where it goes, before anything is read; writing by hand is an equal answer.",
    path: "/?demo=onboarding&show=ai",
    see: ["Shall Akatsuki write", "Yes, write for me", "No, I write myself"],
    wait: 6,
  },
  {
    id: "onboarding-ready",
    title: "Ready",
    caption: "The last step says what comes first and what follows.",
    path: "/?demo=onboarding&show=ready",
    see: ["on its way", "Open your mail"],
    wait: 6.5,
  },
  {
    id: "home",
    title: "The run",
    caption: "One person at a time: what they want, their words, and an answer that is ready to send.",
    path: "/",
    see: ["Ravi Menon", "Say yes or no", "Hi Ravi", "Send"],
    wait: 4,
  },
  {
    id: "home-set-aside",
    title: "Set aside",
    caption:
      "What needs no answer, by kind, with one press to archive each; the people who only wrote come last.",
    path: "/?show=finish",
    see: ["everyone", "Newsletters", "Archive 6", "Read them"],
    wait: 5,
  },
  {
    id: "conversation",
    title: "A conversation",
    caption:
      "Opened from the list: the request as a sentence, the message, and three answers to choose from.",
    path: "/thread/ines-contract",
    see: ["Ines Duarte", "7.2", "Hi Ines", "Send"],
    wait: 4,
  },
  {
    id: "conversation-long",
    title: "A long conversation",
    caption: "Six messages between three people; the newest stands open and the reply goes to both.",
    path: "/thread/tomas-launch",
    see: ["Tomas", "To Tomas and Aiko", "Hi both", "Send"],
    wait: 4,
  },
  {
    id: "html-mail",
    title: "A designed newsletter",
    caption: "Mail with a layout of its own keeps it, sanitised, as a card.",
    path: "/thread/margins-41",
    see: ["Margins", "slower homepage", "Done"],
    wait: 5.5,
  },
  {
    id: "reply-changed",
    title: "Changed by a sentence",
    caption:
      "After “add that I am away on Friday”: the paper moves to the new words, and Undo is beside the field.",
    path: "/?show=changed",
    see: ["away on Friday", "Say what to change", "Send"],
    wait: 5.5,
  },
  {
    id: "reply-blank",
    title: "A blank to fill in",
    caption: "Akatsuki does not guess the time: the gap is marked, the field asks for it, and Send waits.",
    path: "/thread/lena-kickoff?show=fill",
    see: ["Hi Lena", "Fill in the time"],
    wait: 6,
  },
  {
    id: "reply-by-hand",
    title: "Written by hand",
    caption: "The same paper, empty, with the keyboard; one press brings Akatsuki’s reply back.",
    path: "/?show=byhand",
    see: ["Ravi", "Akatsuki"],
    wait: 5.5,
  },
  {
    id: "recipients",
    title: "Who gets it",
    caption: "Everyone the reply goes to, the address it comes from, and its subject.",
    path: "/thread/tomas-launch?show=fields",
    see: ["To", "Cc", "From", "Subject"],
    wait: 5.5,
  },
  {
    id: "send-later",
    title: "Send later",
    caption: "Holding Send: four usual times, or any other in plain words.",
    path: "/?show=send-later",
    see: ["When should it go out", "Tomorrow morning", "Another time"],
    wait: 5,
  },
  {
    id: "sent-undo",
    title: "Sent, with Undo",
    caption: "The next person is already there; the line under the paper takes the last letter back.",
    path: "/?show=sent",
    see: ["Ines Duarte", "Undo"],
    wait: 5.5,
  },
  {
    id: "new-empty",
    title: "A new message",
    caption: "One question instead of a form.",
    path: "/new",
    see: ["What do you want to say", "Write"],
    wait: 4.5,
  },
  {
    id: "new-written",
    title: "A new message, written",
    caption: "From one sentence: the person, the subject and the text.",
    path: "/new?show=written",
    see: ["Kwame", "Dinner on Saturday", "Hi Kwame", "Send"],
    wait: 6,
  },
  {
    id: "later",
    title: "Later",
    caption: "Put a conversation off to a usual time, or say when.",
    path: "/?show=later",
    see: ["When should it come back", "Tomorrow", "Next week"],
    wait: 5,
  },
  {
    id: "labels",
    title: "Labels",
    caption: "The labels of this mailbox; a tap adds or removes one.",
    path: "/?show=labels",
    see: ["Labels", "Clients"],
    wait: 5,
  },
  {
    id: "all-mail",
    title: "All mail",
    caption: "The inbox as a list. Whoever waits for an answer also says for what.",
    path: "/mail",
    see: ["Inbox", "Mara Brandt", "Pick up Grandma"],
    wait: 4,
  },
  {
    id: "drafts",
    title: "Drafts",
    caption: "Letters that were begun, from this phone and from the providers, in one list.",
    path: "/mail?place=drafts",
    see: ["Drafts", "Jun Tanaka"],
    wait: 4,
  },
  {
    id: "scheduled",
    title: "Scheduled",
    caption: "Letters that wait for their time, by the day they go out.",
    path: "/mail?place=scheduled",
    see: ["Scheduled", "Ruth"],
    wait: 4,
  },
  {
    id: "select-many",
    title: "Several at once",
    caption: "Holding a line selects it; the button says how many it archives.",
    path: "/mail?show=pick",
    see: ["3 selected", "Archive 3", "Kwame Mensah"],
    wait: 5,
  },
  {
    id: "search",
    title: "Search",
    caption: "A sentence is understood as parts, and each part can be changed or taken out.",
    path: "/mail?q=from:sofia",
    see: ["Search", "From Sofia", "Photos from Saturday"],
    wait: 4.5,
  },
  {
    id: "settings-general",
    title: "Settings",
    caption: "Short questions, each with the answer it has now.",
    path: "/settings",
    see: ["Settings", "Who writes first", "Mailboxes"],
    wait: 4,
  },
  {
    id: "settings-ai",
    title: "Akatsuki writes first",
    caption: "When it writes, what it reads for that, and who does the work.",
    path: "/settings/ai",
    see: ["Akatsuki writes first", "When does it write", "Who does the writing"],
    wait: 4.5,
  },
  {
    id: "settings-memory",
    title: "What Akatsuki knows",
    caption: "Everything it has learned about you, to change or forget.",
    path: "/settings/memory",
    see: ["What Akatsuki", "knows about you"],
    wait: 6,
  },
  {
    id: "settings-accounts",
    title: "Mailboxes",
    caption: "Both mailboxes and the addresses they send from.",
    path: "/settings/accounts",
    see: ["Mailboxes", "sami@northlight", "Add a mailbox"],
    wait: 4,
  },
  {
    id: "settings-labels",
    title: "Labels in Settings",
    caption: "All labels, by mailbox, to rename, add or delete.",
    path: "/settings/labels",
    see: ["Labels", "Clients", "Travel"],
    wait: 4,
  },
  {
    id: "settings-rules",
    title: "Rules",
    caption: "Each rule is the sentence of what it does.",
    path: "/settings/rules",
    see: ["Rules", "archive"],
    wait: 4,
  },
  {
    id: "settings-billing",
    title: "Your plan",
    caption: "The plan and when it renews, without a price, because the App Store does not allow one here.",
    path: "/settings?show=plan",
    see: ["Your plan", "Next renewal", "Delete account"],
    wait: 4.5,
  },
  {
    id: "help",
    title: "Gestures and keys",
    caption: "Every gesture and key; each of them also has a button.",
    path: "/settings/help",
    see: ["Gestures and keys", "Hold Send"],
    wait: 4,
  },
  {
    id: "done",
    title: "Nobody is waiting",
    caption: "The end of the run, with one press for everything that needs no answer.",
    path: "/?demo=done",
    see: ["everyone", "Archive all 11"],
    wait: 4.5,
  },
  {
    id: "ai-writing",
    title: "While it writes",
    caption: "Their message can be read at once; the answer arrives on the paper and Send waits for it.",
    path: "/",
    see: ["Ravi Menon", "Send"],
    not: ["Hi Ravi"],
    live: true,
    wait: 1.6,
  },
  {
    id: "ai-error",
    title: "When writing fails",
    caption: "What went wrong, one press to try again, and writing by hand as before.",
    path: "/?demo=ai-error",
    see: ["could not write", "Try again", "Write it myself"],
    wait: 5,
  },
  {
    id: "ai-off",
    title: "Without Akatsuki",
    caption: "The same mail and the same paper, empty; turning it on is offered once.",
    path: "/?demo=ai-off",
    see: ["Ines Duarte", "Write to Ines", "Turn it on"],
    wait: 4.5,
  },
  {
    id: "offline",
    title: "No connection",
    caption: "The mail that was kept can be read; the reply is written once the phone is back.",
    path: "/?demo=offline",
    see: ["No connection", "Ravi Menon"],
    wait: 5,
  },
  {
    id: "empty",
    title: "No mail yet",
    caption: "A connected mailbox with nothing in it leads to a new message.",
    path: "/?demo=empty",
    see: ["everyone", "New message"],
    wait: 4.5,
  },
  {
    id: "home-list",
    title: "Who is still to come",
    caption: "The whole run as a list, to jump to somebody.",
    path: "/?show=list",
    see: ["Ravi", "Ines", "Lena"],
    wait: 5,
  },
  {
    id: "menu",
    title: "More",
    caption: "The menu of a conversation, and the way to All mail, a new message and Settings.",
    path: "/?show=menu",
    see: ["Star", "Forward", "All mail", "Settings"],
    wait: 5,
  },
  {
    id: "reply-edit",
    title: "Changing a word",
    caption: "The paper pulled up, with the keyboard, to change the text itself.",
    path: "/?show=edit",
    see: ["Hi Ravi", "Send"],
    wait: 5.5,
  },
  {
    id: "places",
    title: "Places",
    caption: "Every place mail can be and every label, within reach.",
    path: "/mail?show=places",
    see: ["Inbox", "Drafts", "Labels", "Clients"],
    wait: 5,
  },
  {
    id: "search-open",
    title: "Before a search",
    caption: "A few searches made from this person’s own mail.",
    path: "/mail?show=search",
    see: ["Search", "Unread from the last week", "Files from Kwame"],
    wait: 5,
  },
  {
    id: "reading",
    title: "Nothing asked",
    caption: "The people who only wrote, one at a time, with Done as the button.",
    path: "/read",
    see: ["Kwame Mensah", "Done", "Reply"],
    wait: 4.5,
  },
  {
    id: "new-by-hand",
    title: "A new message by hand",
    caption: "The plain form, for whoever wants it.",
    path: "/new?show=byhand",
    see: ["To", "Subject", "Write your message"],
    wait: 5.5,
  },
  {
    id: "consent",
    title: "Turning it on later",
    caption: "The same words as in the setup, wherever it is turned on.",
    path: "/?demo=ai-consent&show=consent",
    see: ["Let Akatsuki write first", "Turn it on"],
    wait: 5,
  },
];

const unknown = only?.filter((id) => !SHOTS.some((s) => s.id === id)) ?? [];
if (unknown.length > 0) {
  console.error(`unknown ids: ${unknown.join(", ")}\nknown: ${SHOTS.map((s) => s.id).join(", ")}`);
  process.exit(2);
}
const dir = resolve(out);
mkdirSync(dir, { recursive: true });

const run = (cmd, argv) => {
  const r = spawnSync(cmd, argv, { encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr || r.stdout).trim().split("\n").at(-1)}`);
  return r.stdout;
};
/** What a comparison may ignore: tesseract is unsure about case, quotes, spaces, and "rn", "I" and "0" in this type. */
const plain = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9@]/g, "")
    .replace(/rn/g, "m")
    .replace(/[i1]/g, "l")
    .replace(/0/g, "o");
function wrong(png, shot, theme) {
  const [shades] = run("magick", [png, "-colorspace", "Gray", "-format", "%k", "info:"])
    .split(" ")
    .map(Number);
  if (shades < 24) return `blank picture (${shades} shades)`;
  // The paper at the left edge: a white newsletter may fill the middle of a dark page.
  const paper = Number(
    run("magick", [png, "-crop", "12x600+0+400", "-colorspace", "Gray", "-format", "%[fx:mean]", "info:"]),
  );
  if (paper > 0.5 !== (theme === "light")) return `not in ${theme}`;
  // Dark pictures are read as light ones; quiet text needs the contrast. White on crimson is lost there, so that is
  // read from what is nearly white once the paper is taken away.
  const read = join(dir, ".read.png");
  const quiet = [...(theme === "dark" ? ["-negate"] : []), "-level", "20%,95%"];
  const white = ["-threshold", "85%", "-fill", "black", "-draw", "color 0,0 floodfill", "-negate"];
  let text = "";
  for (const [how, mode] of [
    [quiet, "11"],
    [white, "11"],
    [quiet, "3"],
  ]) {
    run("magick", [png, "-colorspace", "Gray", ...how, read]);
    text += ` ${plain(run("tesseract", [read, "-", "--psm", mode]))}`;
    if (shot.see.every((w) => text.includes(plain(w)))) break;
  }
  const missing = shot.see.filter((w) => !text.includes(plain(w)));
  const over = (shot.not ?? []).filter((w) => text.includes(plain(w)));
  if (over.length > 0) return `already past it: "${over[0]}"`;
  return missing.length > 0 ? `not on the picture: ${missing.map((m) => `"${m}"`).join(", ")}` : null;
}

const problems = [];
const started = Date.now();
for (const shot of only ? SHOTS.filter((s) => only.includes(s.id)) : SHOTS) {
  for (const theme of themes) {
    const file = join(dir, `${shot.id}-${theme}.png`);
    const failed = join(dir, `failed-${shot.id}-${theme}.png`);
    const path = `${shot.path}${shot.path.includes("?") ? "&" : "?"}theme=${theme}${shot.live ? "" : "&instant=1"}`;
    let problem = null;
    // A busy Mac is slow to start an app: once more with patience. A moment that passes is taken when it is there.
    const first = shot.wait ?? 3;
    for (const wait of shot.live ? [0, 0.5, 1, 1.6, 2.4].map((more) => first + more) : [first, first + 4]) {
      try {
        run(IOS, ["shot", "focus", path, failed, theme, String(wait)]);
        problem = wrong(failed, shot, theme);
      } catch (e) {
        problem = e.message;
      }
      if (!problem) break;
    }
    if (problem) problems.push(`${shot.id}-${theme}: ${problem}`);
    else renameSync(failed, file);
    process.stdout.write(
      `${problem ? "FAIL" : "ok  "} ${shot.id}-${theme}${problem ? `  ${problem}` : ""}\n`,
    );
  }
}

// The simulator has no haptics and says so; everything else the JavaScript logs as an error counts.
const minutes = Math.min(10, (Date.now() - started) / 60_000);
const since = new Date(Date.now() - minutes * 60_000);
const errors = run(IOS, ["errors", "focus"])
  .split("\n")
  .filter((l) => /^\d{4}-/.test(l) && new Date(l.slice(0, 23).replace(" ", "T")) >= since)
  .map((l) => l.replace(/^.*?\[com\.facebook\.react\.log:javascript\]\s*/, "").slice(0, 300))
  .filter((l) => !/haptic/i.test(l));
for (const e of new Set(errors)) problems.push(`JavaScript error: ${e}`);

const list = join(dir, "shots.json");
const kept = existsSync(list) ? JSON.parse(readFileSync(list, "utf8")) : [];
const entry = ({ id, title, caption }) => ({
  id,
  title,
  caption,
  files: { light: `${id}-light.png`, dark: `${id}-dark.png` },
});
const complete = (s) => ["light", "dark"].every((t) => existsSync(join(dir, `${s.id}-${t}.png`)));
writeFileSync(
  list,
  `${JSON.stringify(
    SHOTS.filter((s) => (!only || only.includes(s.id) || kept.some((k) => k.id === s.id)) && complete(s)).map(
      entry,
    ),
    null,
    2,
  )}\n`,
);
if (problems.length > 0) {
  console.error(`\n${problems.length} problems:\n${problems.join("\n")}`);
  process.exit(1);
}
process.stdout.write(`${only ? only.length : SHOTS.length} screens in ${dir}\n`);
