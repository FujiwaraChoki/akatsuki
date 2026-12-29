// Builds the comparison report: every screen of Focus beside the same screen of Page, in one HTML file.
//
//   node scripts/redesign/report.mjs <shots dir> <out.html> [--ios-focus=<dir>] [--ios-page=<dir>]
//
// <shots dir> holds focus-web, page-web and, when the simulator was photographed, focus-ios and page-ios, each written by
// scripts/redesign/shots/<name>.mjs. Without simulator pictures the --ios-* folders (<id>-light.png, <id>-dark.png from
// the browser build) stand in and are labelled as such. Needs ImageMagick.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const args = process.argv.slice(2);
const [shots, out] = args.filter((a) => !a.startsWith("--"));
const flag = (n) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
if (!shots || !out) {
  console.error(
    "usage: node scripts/redesign/report.mjs <shots dir> <out.html> [--ios-focus=] [--ios-page=]",
  );
  process.exit(2);
}

const GROUPS = [
  [
    "The day",
    ["home", "home-list", "home-line", "home-set-aside", "reading", "command-plan", "done", "empty"],
  ],
  ["A conversation", ["conversation", "conversation-long", "html-mail", "menu", "person", "later", "labels"]],
  [
    "The reply",
    ["reply-changed", "reply-blank", "reply-edit", "reply-by-hand", "recipients", "send-later", "sent-undo"],
  ],
  ["A new message", ["new-empty", "new-written", "new-by-hand"]],
  [
    "All mail and search",
    ["all-mail", "places", "select-many", "drafts", "scheduled", "search-open", "search"],
  ],
  [
    "When Akatsuki is busy, off or offline",
    ["ai-writing", "ai-error", "ai-off", "consent", "offline", "offline-conversation"],
  ],
  [
    "Starting",
    ["signin", "signin-code", "onboarding-connect", "onboarding-imap", "onboarding-ai", "onboarding-ready"],
  ],
  [
    "Settings and help",
    [
      "settings-general",
      "settings-ai",
      "settings-memory",
      "settings-accounts",
      "settings-labels",
      "settings-rules",
      "settings-snippets",
      "settings-people",
      "settings-devices",
      "settings-billing",
      "settings-account",
      "help",
    ],
  ],
];
const NAMES = {
  home: "Home",
  "home-list": "Everyone who waits",
  "home-line": "The line, opened",
  "home-set-aside": "Set aside",
  reading: "Worth reading",
  "command-plan": "A command and its plan",
  done: "Finished",
  empty: "An empty mailbox",
  conversation: "A conversation",
  "conversation-long": "A long conversation",
  "html-mail": "A designed newsletter",
  menu: "The menu",
  person: "A person",
  later: "Later",
  labels: "Labels",
  "reply-changed": "Changed by saying so",
  "reply-blank": "Something only you know",
  "reply-edit": "Editing the text",
  "reply-by-hand": "Write it myself",
  recipients: "Who gets it",
  "send-later": "Send later",
  "sent-undo": "Sent, with Undo",
  "new-empty": "A new message",
  "new-written": "Written from one sentence",
  "new-by-hand": "A new message by hand",
  "all-mail": "All mail",
  places: "Places",
  "select-many": "Several at once",
  drafts: "Drafts",
  scheduled: "Scheduled",
  "search-open": "Search, opened",
  search: "Search in plain words",
  "ai-writing": "While it writes",
  "ai-error": "When writing fails",
  "ai-off": "AI turned off",
  consent: "Turning AI on",
  offline: "Offline",
  "offline-conversation": "A conversation, offline",
  signin: "Sign in",
  "signin-code": "The code",
  "onboarding-connect": "Connect a mailbox",
  "onboarding-imap": "Any other provider",
  "onboarding-ai": "The question about AI",
  "onboarding-ready": "Ready",
  "settings-general": "General",
  "settings-ai": "Akatsuki and AI",
  "settings-memory": "What it remembers",
  "settings-accounts": "Mailboxes",
  "settings-labels": "Labels",
  "settings-rules": "Rules",
  "settings-snippets": "Snippets",
  "settings-people": "People",
  "settings-devices": "Devices",
  "settings-billing": "Plan",
  "settings-account": "Account",
  help: "Keys and gestures",
};

/** Titles and captions of the iPhone pictures stand in the capture scripts; the browser renders share them. */
function captionsOf(version) {
  const file = fileURLToPath(new URL(`./shots/${version}-ios.mjs`, import.meta.url));
  const found = {};
  const re = /id: "([^"]+)",\s+title: "((?:[^"\\]|\\.)*)",\s+caption:\s+"((?:[^"\\]|\\.)*)"/g;
  for (const m of readFileSync(file, "utf8").matchAll(re)) found[m[1]] = JSON.parse(`"${m[3]}"`);
  return found;
}

const source = {};
const pictures = []; // { screen, platform, version, theme, file, caption }
for (const version of ["focus", "page"]) {
  const web = join(shots, `${version}-web`);
  for (const s of JSON.parse(readFileSync(join(web, "shots.json"), "utf8"))) {
    const add = (platform, theme, name) =>
      name &&
      pictures.push({ screen: s.id, platform, version, theme, file: join(web, name), caption: s.caption });
    add("web", "light", s.files.light);
    add("web", "dark", s.files.dark);
    add("phone", "light", s.files.phone);
  }
  const real = join(shots, `${version}-ios`);
  const simulator = existsSync(join(real, "shots.json"));
  source[version] = simulator ? "simulator" : "browser";
  const dir = simulator ? real : flag(`ios-${version}`);
  if (!dir) throw new Error(`no iPhone pictures for ${version}`);
  for (const [id, caption] of Object.entries(captionsOf(version)))
    for (const theme of ["light", "dark"]) {
      const file = join(dir, `${id}-${theme}.png`);
      if (!existsSync(file)) throw new Error(`missing ${file}`);
      pictures.push({ screen: id, platform: "ios", version, theme, file, caption });
    }
}
const known = new Set(GROUPS.flatMap(([, ids]) => ids));
const lost = [...new Set(pictures.map((p) => p.screen))].filter((id) => !known.has(id) || !NAMES[id]);
if (lost.length) throw new Error(`screens without a place in the report: ${lost.join(", ")}`);

const tmp = mkdtempSync(join(tmpdir(), "akatsuki-report-"));
const queue = pictures.map((p, i) => [p, i]);
await Promise.all(
  Array.from({ length: Math.min(8, availableParallelism()) }, async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [p, i] = next;
      const to = join(tmp, `${i}.webp`);
      await run("magick", [
        p.file,
        "-resize",
        p.platform === "web" ? "1800x>" : "720x>",
        "-quality",
        "82",
        to,
      ]);
      p.data = readFileSync(to).toString("base64");
    }
  }),
);
rmSync(tmp, { recursive: true });

const images = {};
for (const p of pictures) images[`${p.version}/${p.platform}/${p.theme}/${p.screen}`] = p.data;
const captions = {};
for (const p of pictures) captions[`${p.version}/${p.platform}/${p.screen}`] = p.caption;

const template = readFileSync(new URL("./report.html.tpl", import.meta.url), "utf8");
const fill = {
  DATA: JSON.stringify({ groups: GROUPS, names: NAMES, captions, source }).replaceAll("<", "\\u003c"),
  IMAGES: JSON.stringify(images),
  COUNT: String(pictures.length),
  SCREENS: String(new Set(pictures.map((p) => p.screen)).size),
};
writeFileSync(
  out,
  template.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in fill)) throw new Error(`unknown field ${k}`);
    return fill[k];
  }),
);
const mb = statSync(out).size / 1e6;
console.log(`${pictures.length} pictures, ${mb.toFixed(1)} MB, iPhone: ${JSON.stringify(source)} -> ${out}`);
if (mb > 32) process.exitCode = 1;
