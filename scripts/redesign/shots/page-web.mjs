// Photographs every screen of Page for web from its built output, on the demo mailbox.
//
//   node scripts/redesign/shots/page-web.mjs <outdir> [--only=home,search] [--no-build]
//
// Writes <id>-light.png and <id>-dark.png (1440x900 at 2x), phone-<id>-light.png (390x844 at 2x) for a few, and
// shots.json. Builds the demo, serves it on port 4402 for as long as it runs, and stops with an error on a state it
// cannot reach, a console error, an unknown id or a blank picture. With --only, shots.json keeps the other entries.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = fileURLToPath(new URL("../../../apps/web/", import.meta.url));
const { chromium } = createRequire(join(WEB, "package.json"))("@playwright/test");
const PORT = 4402;
const BASE = `http://localhost:${PORT}`;
const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith("--"));
const only = args
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",")
  .filter(Boolean);
if (!out) {
  console.error("usage: node scripts/redesign/shots/page-web.mjs <outdir> [--only=<ids>] [--no-build]");
  process.exit(2);
}

const button = (p, name) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const press = async (p, ...keys) => {
  for (const k of keys) await p.keyboard.press(k);
};
const text = (t) => (p) => p.getByText(t).first();
const heading = (name) => (p) => p.getByRole("heading", { name }).first();
const send = (p) => p.locator(".pa-button--send").first();
const line = (p) => p.getByLabel("Tell Akatsuki what to do");
/** The page is written: what needs an answer, and what was set aside. */
const written = (p) =>
  p.waitForFunction(() => /Set aside\./.test(document.querySelector(".pa-today")?.textContent ?? ""));
/** The reply has its words. */
const answered = (p) =>
  p.waitForFunction(() => (document.querySelector(".pa-editor__area")?.value ?? "").trim().length > 40);
const say = async (p, words) => {
  await line(p).fill(words);
  await line(p).press("Enter");
};
/** Unfolds the sentence of a conversation, as a click on it does. */
const unfold = (id) => async (p) => {
  await written(p);
  await p.locator(`.pa-today [data-thread="${id}"]`).first().click();
  await answered(p);
};

/**
 * id, title, caption; `path` and `q` (demo parameters) open it, `go` walks to the state, `see` must be on screen.
 * `live` lets the demo stream; `phone` also takes it at 390x844.
 */
const SHOTS = [
  {
    id: "signin",
    title: "Sign in",
    caption: "One field and one button, with Google and Microsoft in the line below.",
    q: "demo=signedout",
    see: (p) => p.getByLabel("Your email address"),
  },
  {
    id: "signin-code",
    title: "Sign-in code",
    caption: "The same page asks for the six digits from the email; the link in it works as well.",
    q: "demo=signedout",
    go: async (p) => {
      await p.getByLabel("Your email address").fill("sami@northlight.example.com");
      await press(p, "Enter");
    },
    see: (p) => p.getByLabel("The six digits"),
  },
  {
    id: "onboarding-connect",
    title: "Connect a mailbox",
    caption: "Setting up asks one thing on a page: where the mail is.",
    path: "/onboarding",
    q: "demo=onboarding",
    go: toMailbox,
    see: (p) => button(p, /Gmail/),
  },
  {
    id: "onboarding-imap",
    title: "Connect over IMAP",
    caption: "Any other mailbox is connected with its address and password; the servers are looked up.",
    path: "/onboarding",
    q: "demo=onboarding",
    go: async (p) => {
      await toMailbox(p);
      await button(p, /Another mailbox/).click();
    },
    see: (p) => p.getByLabel("Password"),
  },
  {
    id: "onboarding-ai",
    title: "Consent to AI",
    caption:
      "It says what is read and where it goes before anything is written; without AI is an equal choice.",
    path: "/onboarding",
    q: "demo=onboarding",
    go: connect,
    see: (p) => button(p, "Use Akatsuki without AI"),
  },
  {
    id: "onboarding-ready",
    title: "Ready",
    caption: "The last page says what happens next.",
    path: "/onboarding",
    q: "demo=onboarding",
    go: async (p) => {
      await connect(p);
      await button(p, "Use Akatsuki without AI").waitFor();
      await p.locator(".pa-button").first().click();
      await button(p, "Use Akatsuki without AI").waitFor({ state: "detached" });
    },
    see: (p) => p.locator(".pa-button"),
  },
  {
    id: "home",
    title: "Today",
    caption:
      "The mail of the morning as prose: full ink needs an answer, grey may be skipped, every sentence opens.",
    go: written,
    see: text(/Five people need you/),
    phone: true,
  },
  {
    id: "home-set-aside",
    title: "Set aside",
    caption: "A group that was set aside unfolds into its conversations, with one word to archive them all.",
    go: async (p) => {
      await written(p);
      await p
        .locator(".pa-today")
        .getByText(/ix newsletters/)
        .first()
        .click();
    },
    see: (p) => button(p, /^Archive/),
  },
  {
    id: "conversation",
    title: "A conversation",
    caption: "The page parts where the sentence stood: the message, then the answer that is already written.",
    go: unfold("ravi-portfolio"),
    see: send,
    phone: true,
  },
  {
    id: "conversation-long",
    title: "A long conversation",
    caption: "Six messages between three people; what was said before is folded above the last one.",
    go: unfold("tomas-launch"),
    see: send,
  },
  {
    id: "html-mail",
    title: "A designed newsletter",
    caption: "Mail made of HTML is shown in a sandboxed frame, as its sender designed it.",
    path: "/inbox/t/margins-41",
    go: (p) => p.waitForTimeout(900),
    see: (p) => p.locator("iframe").first(),
  },
  {
    id: "reply-changed",
    title: "A reply changed by asking",
    caption: "The line at the bottom knows what is open: “add that I am away on Friday” rewrote the answer.",
    go: async (p) => {
      await unfold("ravi-portfolio")(p);
      await say(p, "add that I am away on Friday");
      await p.waitForFunction(() => /friday/i.test(document.querySelector(".pa-editor__area")?.value ?? ""));
    },
    see: (p) => button(p, "Earlier version"),
  },
  {
    id: "reply-blank",
    title: "A blank to fill in",
    caption: "Akatsuki does not guess the time: it leaves a blank and holds Send until it is filled.",
    go: async (p) => {
      await unfold("lena-kickoff")(p);
      // Send is held, which is what the press is about.
      await send(p).click({ force: true });
    },
    see: text(/time before you send/),
  },
  {
    id: "reply-by-hand",
    title: "Written by hand",
    caption: "“Write it myself” gives an empty sheet; the written answer is one press away.",
    go: async (p) => {
      await unfold("ravi-portfolio")(p);
      await button(p, "Write it myself").click();
      await p.keyboard.type(
        "Hi Ravi,\n\nYes, I will lead the review. I am out on Friday, so let us talk on Wednesday.",
      );
    },
    see: (p) => button(p, "Let Akatsuki write it"),
  },
  {
    id: "recipients",
    title: "Recipients",
    caption: "Who it goes to, copies, the sending address and the subject, all in one sentence.",
    go: async (p) => {
      await unfold("ravi-portfolio")(p);
      await button(p, /^To /).click();
    },
    see: (p) => p.getByLabel("Subject"),
  },
  {
    id: "send-later",
    title: "Send later",
    caption: "The usual times, or a time in your own words.",
    go: async (p) => {
      await unfold("ravi-portfolio")(p);
      await button(p, "More").click();
      await p.getByRole("menuitem", { name: /^Send later/ }).click();
    },
    see: (p) => p.getByLabel("Say when"),
  },
  {
    id: "sent-undo",
    title: "Sent, with undo",
    caption: "The sentence is rewritten in the past tense where it stood, with Undo in the margin.",
    go: async (p) => {
      await unfold("ravi-portfolio")(p);
      await send(p).click();
    },
    see: (p) => button(p, /^Undo/),
  },
  {
    id: "new-empty",
    title: "New letter",
    caption: "A letter starts with one question instead of empty fields.",
    path: "/compose",
    see: (p) => p.locator("main").first(),
  },
  {
    id: "new-written",
    title: "A new letter, written",
    caption: "One sentence became the recipient, the subject and the text, each of them editable.",
    path: "/compose",
    go: async (p) => {
      await p
        .locator(".pa-letter textarea")
        .fill("tell Tomas that dinner moves to eight and ask whether he brings the wine");
      await button(p, "Write it").click();
      await answered(p);
    },
    see: send,
    phone: true,
  },
  {
    id: "command-plan",
    title: "A plan before anything changes",
    caption: "“Archive the newsletters” first shows which six; each can be left out.",
    go: async (p) => {
      await written(p);
      await say(p, "archive the newsletters");
    },
    see: (p) => button(p, "Archive 6"),
  },
  {
    id: "later",
    title: "Later",
    caption: "Put a conversation off until a usual time, or one you type.",
    go: async (p) => {
      await unfold("ravi-portfolio")(p);
      await button(p, "Later").click();
    },
    see: (p) => p.getByLabel("Say when"),
  },
  {
    id: "labels",
    title: "Label a conversation",
    caption: "Labels are found by typing, or made on the spot.",
    go: async (p) => {
      await unfold("ravi-portfolio")(p);
      await button(p, "More").click();
      await p.getByRole("menuitem", { name: /^Label/ }).click();
    },
    see: (p) => p.getByLabel("Find or make a label"),
  },
  {
    id: "all-mail",
    title: "The index",
    caption: "All mail set like the index of a book, one line for each conversation.",
    path: "/all",
    see: text(/Halden Press agreement/),
    phone: true,
  },
  {
    id: "drafts",
    title: "Drafts",
    caption: "Letters that were begun, opened where they were left.",
    path: "/drafts",
    see: heading("Drafts"),
  },
  {
    id: "scheduled",
    title: "Scheduled",
    caption: "Letters that leave by themselves and reminders, with their times.",
    path: "/reminders",
    see: heading("Scheduled"),
  },
  {
    id: "select-many",
    title: "Several at once",
    caption: "Chosen entries share one bar that grows out of the command line.",
    path: "/all",
    go: async (p) => {
      await text(/Halden Press agreement/)(p).waitFor();
      await press(p, "ArrowDown", "x", "Shift+J", "Shift+J");
    },
    see: text(/hree chosen/),
  },
  {
    id: "search",
    title: "Search",
    caption: "A search is read back as a sentence whose parts can be changed, with the operators below.",
    go: async (p) => {
      await written(p);
      await say(p, "find files from Ines");
      await text(/Halden Press agreement/)(p).waitFor();
    },
    see: (p) => p.getByLabel("The search in operators"),
    phone: true,
  },
  {
    ...part(
      "general",
      "settings-general",
      "Settings",
      "Settings are sentences; the underlined words can be changed.",
    ),
    phone: true,
  },
  part(
    "ai",
    "settings-ai",
    "Settings: Akatsuki",
    "What it does by itself, who does the writing, and where words go.",
  ),
  part(
    "memory",
    "settings-memory",
    "Settings: memory",
    "Everything Akatsuki has learned, to correct or to forget.",
  ),
  part(
    "accounts",
    "settings-accounts",
    "Settings: mailboxes",
    "Mailboxes, the addresses they send from, and signatures.",
  ),
  part("labels", "settings-labels", "Settings: labels", "The labels of each mailbox."),
  part("rules", "settings-rules", "Settings: rules", "Rules written out as sentences."),
  part(
    "billing",
    "settings-billing",
    "Settings: billing",
    "What it costs and where the subscription stands.",
  ),
  {
    id: "help",
    title: "Keys",
    caption: "Every key, grouped by what it is for.",
    go: async (p) => {
      await written(p);
      await p.evaluate(() => document.dispatchEvent(new Event("pa:help")));
    },
    see: (p) => p.getByRole("dialog"),
  },
  {
    id: "done",
    title: "Nobody needs you",
    caption: "When nothing is left to answer the page says so, and leaves the rest white.",
    q: "demo=done",
    see: text(/Nobody needs you/),
  },
  {
    id: "ai-writing",
    title: "The answer is being written",
    caption: "Words arrive on the sheet while the message can already be read.",
    path: "/home/t/ravi-portfolio",
    live: true,
    go: (p) => p.waitForFunction(() => (document.querySelector(".pa-editor__area")?.value ?? "").length > 25),
    see: (p) => p.locator(".pa-editor__area"),
  },
  {
    id: "ai-error",
    title: "The answer could not be written",
    caption: "What happened, and two ways on: try again, or write it yourself.",
    path: "/home/t/ravi-portfolio",
    q: "demo=ai-error",
    see: (p) => button(p, "Try again"),
  },
  {
    id: "ai-off",
    title: "Without AI",
    caption: "The page lists who wrote and what about, and offers once to turn Akatsuki on.",
    q: "demo=ai-off",
    see: (p) => button(p, "Turn it on"),
  },
  {
    id: "offline",
    title: "Offline",
    caption: "Mail stays readable, and what you do waits for the connection.",
    q: "demo=offline",
    see: text(/offline|no connection/i),
  },
  {
    id: "empty",
    title: "A mailbox without mail",
    caption: "Nothing has arrived yet.",
    q: "demo=empty",
    go: (p) => p.waitForTimeout(600),
    see: (p) => p.locator(".pa-today"),
  },
  part("snippets", "settings-snippets", "Settings: snippets", "Words to use again, by a short name."),
  part("senders", "settings-people", "Settings: people", "Who matters, and who may not write."),
  part("devices", "settings-devices", "Settings: devices", "Where you are signed in."),
  part("account", "settings-account", "Settings: account", "Your name, sign out, export and delete."),
];

function part(section, id, title, caption) {
  return {
    id,
    title,
    caption,
    path: `/settings/${section}`,
    // What Akatsuki knows is learned a few seconds after the first start.
    go: (p) => p.waitForTimeout(section === "memory" ? 5500 : 700),
    see: (p) => p.locator(".pa-set h1").first(),
  };
}

/** Past the name, to the question where the mail is. */
async function toMailbox(p) {
  await p.getByLabel("The name under your letters").or(p.locator(".pa-ways")).first().waitFor();
  if (await button(p, "Continue").isVisible()) await button(p, "Continue").click();
  await p.locator(".pa-ways").waitFor();
}
async function connect(p) {
  await toMailbox(p);
  await button(p, /Gmail/).click();
}

// ---------------------------------------------------------------------------------------------------------------------

const unknown = only?.filter((id) => !SHOTS.some((s) => s.id === id)) ?? [];
if (unknown.length > 0)
  fail(`unknown ids: ${unknown.join(", ")}\nknown: ${SHOTS.map((s) => s.id).join(", ")}`);
function fail(message) {
  console.error(message);
  process.exit(1);
}

const dir = resolve(out);
mkdirSync(dir, { recursive: true });
if (!args.includes("--no-build")) {
  const built = spawnSync("pnpm", ["build:mock:page"], { cwd: WEB, encoding: "utf8" });
  if (built.status !== 0) fail(`The build failed.\n${built.stdout}\n${built.stderr}`);
}
if (await fetch(BASE).catch(() => null)) fail(`Port ${PORT} is taken. Stop what runs there first.`);
const server = spawn(
  process.execPath,
  [join(WEB, "node_modules/vite/bin/vite.js"), "preview", "--outDir", "dist-mock-page"],
  { cwd: WEB, env: { ...process.env, AKATSUKI_WEB_PORT: String(PORT) }, stdio: "ignore" },
);
const stop = () => server.exitCode === null && server.kill();
process.on("exit", stop);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(130));
for (let i = 0; !(await fetch(BASE).catch(() => null)); i++) {
  if (i > 100 || server.exitCode !== null) fail("The preview server did not start.");
  await new Promise((r) => setTimeout(r, 100));
}

const browser = await chromium.launch();
/** How many different colours a picture has; one that shows nothing has a handful. */
const judge = await (await browser.newContext()).newPage();
const colours = (png) =>
  judge.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d");
    c.drawImage(img, 0, 0);
    const d = new Uint32Array(c.getImageData(0, 0, img.width, img.height).data.buffer);
    const counts = new Map();
    for (let i = 0; i < d.length; i += 7) counts.set(d[i], (counts.get(d[i]) ?? 0) + 1);
    const total = d.length / 7;
    return { shades: counts.size, background: Math.max(...counts.values()) / total };
  }, png.toString("base64"));

const problems = [];
async function take(shot, theme, phone) {
  const file = `${phone ? "phone-" : ""}${shot.id}-${theme}.png`;
  const ctx = await browser.newContext({
    viewport: phone ? PHONE : DESK,
    deviceScaleFactor: 2,
    isMobile: phone,
    hasTouch: phone,
    timezoneId: "Europe/Zurich",
    locale: "en-GB",
    colorScheme: theme,
    reducedMotion: "reduce",
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 300)));
  const path = shot.path ?? "/";
  const query = `${shot.q ?? "demo=ready"}&theme=${theme}${shot.live ? "" : "&instant=1"}`;
  try {
    await page.goto(`${BASE}${path}${path.includes("?") ? "&" : "?"}${query}`);
    await page.evaluate(() => document.fonts.ready);
    await shot.go?.(page);
    await shot.see(page).waitFor({ state: "visible" });
    // Fonts, frames and the caret settle; a picture of a moment is taken at once.
    if (!phone && !shot.live) await page.mouse.move(1400, 700);
    if (!shot.live) await page.waitForTimeout(500);
    const png = await page.screenshot({ path: join(dir, file), caret: "initial" });
    const { shades, background } = await colours(png);
    if (shades < 24 || background > 0.999) errors.push(`blank picture (${shades} colours)`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) errors.push(`the page is ${wide} px wider than the window`);
  } catch (e) {
    errors.push(e.message.split("\n").slice(0, 3).join(" "));
    await page.screenshot({ path: join(dir, `failed-${file}`) }).catch(() => {});
  }
  await ctx.close();
  for (const e of new Set(errors)) problems.push(`${file}: ${e}`);
  console.log(`${errors.length > 0 ? "FAIL" : "ok  "} ${file}`);
}

const shots = only ? SHOTS.filter((s) => only.includes(s.id)) : SHOTS;
const jobs = shots.flatMap((s) => [
  () => take(s, "light", false),
  () => take(s, "dark", false),
  ...(s.phone ? [() => take(s, "light", true)] : []),
]);
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }),
);
await browser.close();
stop();

const list = join(dir, "shots.json");
const before = only && existsSync(list) ? JSON.parse(readFileSync(list, "utf8")) : [];
const entry = ({ id, title, caption, phone }) => ({
  id,
  title,
  caption,
  files: {
    light: `${id}-light.png`,
    dark: `${id}-dark.png`,
    ...(phone && { phone: `phone-${id}-light.png` }),
  },
});
writeFileSync(
  list,
  `${JSON.stringify(
    SHOTS.filter((s) => shots.includes(s) || before.some((b) => b.id === s.id)).map(entry),
    null,
    2,
  )}\n`,
);
if (problems.length > 0) fail(`\n${problems.length} problems\n${problems.join("\n")}`);
console.log(`\n${shots.length} screens in ${dir}`);
process.exit(0);
