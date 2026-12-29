// Photographs every screen of Page for iPhone on the simulator of the Mac mini, on the demo mailbox.
//
//   scripts/redesign/ios.sh js page      first, so that the simulator has what is in this checkout
//   node scripts/redesign/shots/page-ios.mjs <outdir> [--only=home,search] [--theme=light]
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
    "usage: node scripts/redesign/shots/page-ios.mjs <outdir> [--only=<ids>] [--theme=light|dark]",
  );
  process.exit(2);
}

/**
 * id, title, caption; `path` with the demo parameters of apps/mobile/ui-page/README.md, `see` are words that must be
 * on the picture and `not` words that must not. `live` lets the demo stream instead of answering at once, so the moment
 * is tried for at several times; `wait` is seconds before the picture.
 */
const SHOTS = [
  {
    id: "signin",
    title: "Sign in",
    caption: "One question and one field; Google and Microsoft wait underneath.",
    path: "/sign-in?demo=signedout",
    see: ["Google", "Microsoft"],
  },
  {
    id: "signin-code",
    title: "The code",
    caption: "The code from the mail, on a line of its own, with the keyboard open.",
    path: "/sign-in?demo=signedout&step=code",
    see: ["sami@northlight", "link instead"],
    wait: 4.5,
  },
  {
    id: "onboarding-connect",
    title: "Where is your mail?",
    caption: "The first question of a new account, with what is kept and what stays with the provider.",
    path: "/welcome?demo=onboarding",
    see: ["Where is your mail", "Google", "another provider"],
  },
  {
    id: "onboarding-imap",
    title: "Another provider",
    caption: "Mail by IMAP: an address and a password, the servers are filled in where they are known.",
    path: "/connect?demo=onboarding&step=server",
    see: ["address", "password"],
  },
  {
    id: "onboarding-ai",
    title: "May Akatsuki read it?",
    caption: "What turning it on means, sentence by sentence, before anything is read; saying no is as easy.",
    path: "/welcome?demo=onboarding&step=ai",
    see: ["May Akatsuki", "without AI"],
  },
  {
    id: "onboarding-ready",
    title: "Ready",
    caption: "The end of the setup, with one button to the page.",
    path: "/welcome?demo=onboarding&step=ready",
    see: ["on its way"],
  },
  {
    id: "home",
    title: "Today",
    caption:
      "The morning's mail as a page: the people who need an answer first, then what was only good to know.",
    path: "/",
    see: ["Wednesday", "Five people need you", "Ravi would like you to lead"],
  },
  {
    id: "home-set-aside",
    title: "Set aside",
    caption: "What needs nobody, to be archived together; each one can be left out first.",
    path: "/?leaf=aside",
    see: ["Archive 11 conversations", "Studio Practice"],
    wait: 4.5,
  },
  {
    id: "conversation",
    title: "A conversation",
    caption:
      "Opened from its sentence: the letter in brief, the answer already written, three stances to choose from.",
    path: "/?open=ravi-portfolio",
    see: ["Ravi Menon", "Read on", "say no and offer a name", "Send"],
    wait: 5.5,
  },
  {
    id: "conversation-long",
    title: "A long conversation",
    caption: "Several earlier letters stay folded into one line; the newest is shown with the answer to it.",
    path: "/?open=tomas-launch",
    see: ["Tomas Novak", "earlier letters", "Send"],
    wait: 5.5,
  },
  {
    id: "html-mail",
    title: "A designed newsletter",
    caption: "Its own design, sanitised, with pictures only after they were asked for.",
    path: "/thread/onfoot-december?images=1",
    see: ["On Foot", "Archive"],
    wait: 6,
  },
  {
    id: "reply-changed",
    title: "Changed by an instruction",
    caption: 'After "yes, but after the 5th" on the line below; Undo brings the earlier version back.',
    path: "/thread/ravi-portfolio?line=yes, but after the 5th",
    see: ["Undo", "Hi Ravi", "5", "Send"],
    wait: 7,
  },
  {
    id: "reply-blank",
    title: "A blank to fill in",
    caption: "Akatsuki does not guess a time it cannot know: the gap is marked and Send waits for it.",
    path: "/thread/lena-kickoff?focus=1",
    see: ["Lena", "time"],
    wait: 6,
  },
  {
    id: "reply-by-hand",
    title: "Written by hand",
    caption: "Write it myself: an empty sheet and the keyboard, with one word to let Akatsuki write again.",
    path: "/?open=ravi-portfolio&write=mine",
    see: ["Let Akatsuki write it", "Send"],
    wait: 5.5,
  },
  {
    id: "recipients",
    title: "Who gets it",
    caption: "Everybody the answer goes to, with a line to add somebody.",
    path: "/thread/tomas-launch?leaf=people",
    see: ["Who gets it", "Tomas Novak"],
    wait: 5.5,
  },
  {
    id: "send-later",
    title: "Send later",
    caption: "Hold Send: five usual times, or any other in one's own words.",
    path: "/thread/ravi-portfolio?leaf=send",
    see: ["When should it leave", "Tomorrow"],
    wait: 5.5,
  },
  {
    id: "sent-undo",
    title: "Sent, with Undo",
    caption: "Back on the page the sentence says what is happening, and takes it back for ten seconds.",
    path: "/?open=ravi-portfolio&send=1",
    see: ["Sending your answer to Ravi", "Undo"],
    wait: 5.5,
  },
  {
    id: "new-empty",
    title: "A new letter",
    caption: "Nothing but one question; the answer goes on the line below.",
    path: "/compose",
    see: ["What do you want to say"],
    wait: 4.5,
  },
  {
    id: "new-written",
    title: "A new letter, written",
    caption: 'From one sentence, "Tell Tomas dinner moves to eight": the person, the subject and the words.',
    path: "/compose?line=Tell Tomas dinner moves to eight",
    see: ["Tomas", "dinner", "Send"],
    wait: 7,
  },
  {
    id: "command-plan",
    title: "A command, before it runs",
    caption: '"Archive the newsletters" lists what it found; each can be left out before anything happens.',
    path: "/?line=archive the newsletters",
    see: ["newsletters", "Archive"],
    wait: 6,
  },
  {
    id: "later",
    title: "Later",
    caption: "Put a conversation off to a time that fits, or say when in words.",
    path: "/?leaf=later",
    see: ["Tomorrow", "Monday"],
    wait: 5,
  },
  {
    id: "labels",
    title: "Labels",
    caption: "The labels of a conversation; a tap adds or removes one.",
    path: "/thread/ravi-portfolio?leaf=label",
    see: ["Labels", "Clients", "Remove", "New label"],
    wait: 5.5,
  },
  {
    id: "all-mail",
    title: "All mail",
    caption: "The index: everything from both mailboxes, one line each, unread in darker ink.",
    path: "/mail?place=all",
    see: ["All mail", "both mailboxes", "Mara Brandt"],
  },
  {
    id: "drafts",
    title: "Drafts",
    caption: "Letters that were begun, from the phone and from the providers, in one list.",
    path: "/mail?place=drafts",
    see: ["Drafts", "Jun Tanaka"],
  },
  {
    id: "scheduled",
    title: "Scheduled",
    caption: "Letters that wait for their time, by the day they leave.",
    path: "/mail?place=scheduled",
    see: ["Scheduled", "Ruth Brandt"],
  },
  {
    id: "select-many",
    title: "Several at once",
    caption: "Choose turns the index into a list to tick; the button says how many it will archive.",
    path: "/mail?choose=3",
    see: ["Choose all", "Archive", "Kwame Mensah"],
    wait: 4.5,
  },
  {
    id: "search",
    title: "Search",
    caption: "A search reads as a sentence, and each underlined part can be changed by a tap.",
    path: "/search?q=from:sofia",
    see: ["Sofia Rossi", "Photos from Saturday"],
    wait: 4,
  },
  {
    id: "settings-general",
    title: "Settings",
    caption: "Settings as sentences: every underlined word is a choice.",
    path: "/settings",
    see: ["Sami Brandt", "Mailboxes and signatures"],
  },
  {
    id: "settings-ai",
    title: "What Akatsuki does",
    caption: "Who does the reading, what that means for the mail, and the word that turns it off.",
    path: "/settings?at=ai",
    see: ["Akatsuki reads for you", "Turn it off"],
  },
  {
    id: "settings-memory",
    title: "What Akatsuki remembers",
    caption: "Everything it has learned, fact by fact, to correct or delete; encrypted end to end.",
    path: "/settings?at=memory",
    see: ["What Akatsuki remembers", "Who you are"],
    wait: 8,
  },
  {
    id: "settings-accounts",
    title: "Mailboxes",
    caption: "Both mailboxes, their addresses and signatures, and a way to connect another.",
    path: "/settings?at=mailboxes",
    see: ["Mailboxes", "Northlight"],
  },
  {
    id: "settings-labels",
    title: "Labels in settings",
    caption: "All labels, to rename, add or delete.",
    path: "/settings?at=labels",
    see: ["Labels", "Clients", "Travel"],
  },
  {
    id: "settings-rules",
    title: "Rules",
    caption: "Each rule is the sentence of what it does, to change word by word.",
    path: "/settings?at=rules",
    see: ["Rules", "When"],
  },
  {
    id: "settings-billing",
    title: "Plan",
    caption:
      "What the plan is and when it renews; no prices, because the App Store does not allow them here.",
    path: "/settings?at=plan",
    see: ["renews on"],
  },
  {
    id: "help",
    title: "Help",
    caption: "The gestures, and the keys of a hardware keyboard.",
    path: "/settings?at=help",
    see: ["Gestures and keys", "Hold Send"],
  },
  {
    id: "done",
    title: "Nobody needs you",
    caption: "The page when everything was answered: it says so, and what was done.",
    path: "/?demo=done",
    see: ["Nobody needs you"],
  },
  {
    id: "ai-writing",
    title: "While it writes",
    caption:
      "The letter can be read at once; the answer is being written under it, and Send waits until it is whole.",
    path: "/thread/ravi-portfolio",
    see: ["Ravi Menon", "To Ravi", "Send"],
    not: ["Best, Sami"],
    live: true,
    wait: 2.2,
  },
  {
    id: "ai-error",
    title: "When writing fails",
    caption: "It says what went wrong and offers to try again, or to write it by hand.",
    path: "/thread/ravi-portfolio?demo=ai-error",
    see: ["Ravi Menon", "Try again", "Write it myself"],
    wait: 5.5,
  },
  {
    id: "ai-off",
    title: "Without Akatsuki",
    caption: "The page without AI: the same mail in the senders' own words, and one word to turn it on.",
    path: "/?demo=ai-off",
    see: ["Akatsuki is off", "Turn it on", "Nine people wrote to you"],
  },
  {
    id: "offline",
    title: "No connection",
    caption: "The mail as it was; what is done now goes out later.",
    path: "/?demo=offline",
    see: ["No connection", "Wednesday"],
  },
  {
    id: "empty",
    title: "No mail yet",
    caption: "A connected mailbox with nothing in it.",
    path: "/?demo=empty",
    see: ["There is no mail here yet"],
  },
  {
    id: "home-line",
    title: "The line, with the keyboard",
    caption: "One line to tell Akatsuki what to do, with examples from this morning's mail.",
    path: "/?focus=line",
    see: ["Tell Akatsuki what to do", "Archive the newsletters"],
    wait: 5,
  },
  {
    id: "offline-conversation",
    title: "An answer without a connection",
    caption:
      "Nothing can be written for you, so the button offers to write by hand; it is kept on the phone.",
    path: "/thread/ravi-portfolio?demo=offline",
    see: ["no connection", "Write it myself"],
    wait: 5.5,
  },
  {
    id: "places",
    title: "Places",
    caption: "Everywhere mail can be, then the labels of each mailbox.",
    path: "/mail?leaf=places",
    see: ["Where to look", "Inbox", "Trash"],
    wait: 4.5,
  },
  {
    id: "person",
    title: "A person",
    caption: "Who this is, a letter to them, and what else they wrote.",
    path: "/thread/ravi-portfolio?leaf=person",
    see: ["Write a new letter"],
    wait: 5.5,
  },
  {
    id: "consent",
    title: "Turning it on",
    caption: "The same terms as in the setup, wherever it is turned on.",
    path: "/?demo=ai-consent&leaf=consent",
    see: ["Turn it on"],
    wait: 4.5,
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
    .replace(/rn/g, "m")
    .replace(/[^a-z0-9@]/g, "")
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
  // read from what is nearly white at the bottom once the paper is taken away.
  const read = join(dir, ".read.png");
  const quiet = [...(theme === "dark" ? ["-negate"] : []), "-level", "20%,95%"];
  const white = [
    ...["-threshold", "85%", "-fill", "black", "-floodfill", "+0+0", "white", "-negate"],
    ...["-gravity", "south", "-crop", "100%x26%+0+0", "+repage"],
  ];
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
        run(IOS, ["shot", "page", path, failed, theme, String(wait)]);
        problem = wrong(failed, shot, theme);
      } catch (e) {
        problem = e.message;
        // Nothing after this can work either.
        if (/Permission denied|Could not resolve|timed out/.test(problem)) {
          console.error(`The Mac mini cannot be reached: ${problem}`);
          process.exit(1);
        }
      }
      if (!problem) break;
    }
    if (problem) problems.push(`${shot.id}-${theme}: ${problem}`);
    else renameSync(failed, file);
    console.log(`${problem ? "FAIL" : "ok  "} ${shot.id}-${theme}${problem ? `  ${problem}` : ""}`);
  }
}

// The simulator has no haptics and says so; everything else the JavaScript logs as an error counts.
const minutes = Math.min(10, (Date.now() - started) / 60_000);
const since = new Date(Date.now() - minutes * 60_000);
const errors = run(IOS, ["errors", "page"])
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
console.log(`${only ? only.length : SHOTS.length} screens in ${dir}`);
