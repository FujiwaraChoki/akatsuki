// Photographs every screen of Focus for web from its built output, on the demo mailbox.
//
//   node scripts/redesign/shots/focus-web.mjs <outdir> [--only=home,search] [--no-build]
//
// Writes <id>-light.png and <id>-dark.png (1440x900 at 2x), phone-<id>-light.png (390x844 at 2x) for a few, and
// shots.json. Builds the demo, serves it on port 4401 for as long as it runs, and stops with an error on a state it
// cannot reach, a console error, an unknown id or a blank picture. With --only, shots.json keeps the other entries.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = fileURLToPath(new URL("../../../apps/web/", import.meta.url));
const { chromium } = createRequire(join(WEB, "package.json"))("@playwright/test");
const PORT = 4401;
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
  console.error("usage: node scripts/redesign/shots/focus-web.mjs <outdir> [--only=<ids>] [--no-build]");
  process.exit(2);
}

const button = (p, name) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const press = async (p, ...keys) => {
  for (const k of keys) await p.keyboard.press(k);
};
/** The answer is on the paper: it has words, and the page says whose turn it is. */
const answered = (p) =>
  p.waitForFunction(() => document.querySelector(".fo-editor")?.innerText.trim().length > 40);
const text = (t) => (p) => p.getByText(t).first();
const heading = (name) => (p) => p.getByRole("heading", { name }).first();

/**
 * id, title, caption; `path` and `q` (demo parameters) open it, `go` walks to the state, `see` must be on screen.
 * `live` lets the demo stream; `phone` also takes it at 390x844, where `phoneGo` replaces `go` when the way differs.
 */
const SHOTS = [
  {
    id: "signin",
    title: "Sign in",
    caption: "One field and one button, with Google and Microsoft as the quieter way in.",
    q: "demo=signedout",
    see: heading(/./),
  },
  {
    id: "signin-code",
    title: "Sign-in code",
    caption: "The same page asks for the six digits from the email.",
    q: "demo=signedout",
    go: async (p) => {
      await p.getByLabel("Your email address").fill("sami@northlight.example.com");
      await press(p, "Enter");
    },
    see: (p) => p.getByLabel("Six digits from the email"),
  },
  {
    id: "onboarding-connect",
    title: "Connect a mailbox",
    caption: "Setup starts with where your mail is.",
    path: "/onboarding",
    q: "demo=onboarding",
    see: heading("Where is your mail?"),
  },
  {
    id: "onboarding-imap",
    title: "Connect over IMAP",
    caption: "Any other mailbox is connected with its address, password and servers.",
    path: "/onboarding",
    q: "demo=onboarding",
    go: (p) => button(p, /imap|other|another/i).click(),
    see: (p) => p.getByLabel("Password"),
  },
  {
    id: "onboarding-ai",
    title: "Consent to AI",
    caption:
      "What leaves the device is said before anything is written, and writing by hand is an equal choice.",
    path: "/onboarding",
    q: "demo=onboarding",
    go: connect,
    see: heading("Shall Akatsuki write your first drafts?"),
  },
  {
    id: "onboarding-ready",
    title: "Ready",
    caption: "The last step says what happens next.",
    path: "/onboarding",
    q: "demo=onboarding",
    go: async (p) => {
      await connect(p);
      await heading("Shall Akatsuki write your first drafts?")(p).waitFor();
      await p.locator(".fo-button:not([data-quiet])").first().click();
    },
    see: heading("Your mail is on its way."),
  },
  {
    id: "home",
    title: "The run",
    caption: "One conversation at a time: what the person wants, their words, and an answer ready to send.",
    go: answered,
    see: (p) => button(p, "Send"),
    phone: true,
  },
  {
    id: "home-set-aside",
    title: "Set aside",
    caption: "Mail that asks for nothing waits here in groups, with one word to archive each.",
    go: async (p) => {
      await answered(p);
      await button(p, "Everything else").click();
    },
    see: heading("Set aside"),
  },
  {
    id: "conversation",
    title: "A conversation",
    caption: "Ines asks about a contract; the attachment and the earlier mail are one press away.",
    path: "/inbox/t/ines-contract",
    go: answered,
    see: (p) => button(p, "Send"),
    phone: true,
  },
  {
    id: "conversation-long",
    title: "A long conversation",
    caption: "Six messages between three people, with the older ones opened.",
    path: "/inbox/t/tomas-launch",
    go: async (p) => {
      await answered(p);
      await button(p, /earlier messages/).click();
    },
    see: (p) => p.getByLabel("The other messages, newest first"),
  },
  {
    id: "html-mail",
    title: "A designed newsletter",
    caption: "Mail made of HTML is shown in a sandboxed frame, as its sender designed it.",
    path: "/inbox/t/margins-41",
    go: (p) => p.waitForTimeout(900),
    see: (p) => p.locator("iframe"),
  },
  {
    id: "reply-changed",
    title: "A reply changed by asking",
    caption: "“Say what to change” rewrites the answer in place, and the version before is one step back.",
    go: async (p) => {
      await answered(p);
      const was = await p.locator(".fo-editor").first().innerText();
      await p.getByLabel("Say what to change").fill("add that I am away on Friday");
      await press(p, "Enter");
      await p.waitForFunction((w) => {
        const now = document.querySelector(".fo-editor")?.innerText ?? "";
        return now !== w && /friday/i.test(now);
      }, was);
    },
    see: (p) => button(p, "Previous version"),
  },
  {
    id: "reply-blank",
    title: "A blank to fill in",
    caption: "Akatsuki does not guess the time: it leaves a blank and holds Send until it is filled.",
    go: async (p) => {
      await answered(p);
      await button(p, "Lena Fischer").click();
      await p.waitForFunction(
        () =>
          document.querySelector(".fo-stage:not(.fo-ghost) .fo-who__name")?.textContent === "Lena Fischer",
      );
      await answered(p);
      await button(p, /^Fill in the time/).click();
    },
    see: (p) => button(p, /^Fill in the time/),
  },
  {
    id: "reply-by-hand",
    title: "Written by hand",
    caption: "“Write it myself” turns the same paper into a plain editor; the written draft is kept.",
    go: async (p) => {
      await answered(p);
      await button(p, "Write it myself").click();
      await p.keyboard.type(
        "Hi Ravi,\nYes, I will take the review. I am out of the studio on Friday, so let us talk on Wednesday.",
      );
    },
    see: (p) => button(p, "Let Akatsuki write it"),
  },
  {
    id: "recipients",
    title: "Recipients",
    caption: "Who it goes to, copies, the sending address and the subject open above the text.",
    go: async (p) => {
      await answered(p);
      await button(p, /^To /).click();
    },
    see: (p) => p.getByRole("combobox").first(),
  },
  {
    id: "send-later",
    title: "Send later",
    caption: "The usual times, or a time in your own words.",
    go: async (p) => {
      await answered(p);
      await button(p, "More ways to send").click();
      await p.getByRole("menuitem", { name: "Send later" }).click();
    },
    see: (p) => p.getByPlaceholder("Friday at 10, in two weeks"),
  },
  {
    id: "sent-undo",
    title: "Sent, with undo",
    caption: "After Send the next person is there at once, and the line at the bottom left takes it back.",
    go: async (p) => {
      await answered(p);
      await button(p, "Send").click();
      await p.waitForFunction(
        () => document.querySelector(".fo-stage:not(.fo-ghost) .fo-who__name")?.textContent !== "Ravi Menon",
      );
      await answered(p);
    },
    see: (p) => button(p, /^Undo/),
  },
  {
    id: "new-empty",
    title: "New message",
    caption: "A message starts with one question instead of empty fields.",
    path: "/compose",
    see: (p) => p.locator(".fo-question textarea"),
  },
  {
    id: "new-written",
    title: "A new message, written",
    caption: "One sentence became the recipient, the subject and the text, all of them editable.",
    path: "/compose",
    go: async (p) => {
      await p
        .locator(".fo-question textarea")
        .fill("Tell Tomas that dinner moves to eight and ask whether he brings the wine");
      await press(p, "Enter");
      await answered(p);
    },
    see: (p) => button(p, "Send"),
    phone: true,
  },
  {
    id: "later",
    title: "Later",
    caption: "Put a conversation off until a usual time or one you type.",
    go: async (p) => {
      await answered(p);
      await button(p, "Later").click();
    },
    see: (p) => p.getByPlaceholder("Friday at 10, in two weeks"),
  },
  {
    id: "labels",
    title: "Label a conversation",
    caption: "Labels are found by typing; those in use are marked.",
    go: async (p) => {
      await answered(p);
      await button(p, "More for this conversation").click();
      await p.getByRole("menuitem", { name: "Label" }).click();
    },
    see: (p) => p.getByRole("option").first(),
  },
  {
    id: "all-mail",
    title: "All mail",
    caption: "Everything, newest first, with search on top and the places behind the title.",
    path: "/all",
    see: (p) => p.locator(".fo-mail").first(),
    phone: true,
  },
  {
    id: "drafts",
    title: "Drafts",
    caption: "Started messages from both accounts, opened where they were left.",
    path: "/drafts",
    see: (p) => p.locator(".fo-mail").first(),
  },
  {
    id: "scheduled",
    title: "Scheduled",
    caption: "What goes out later, with the time it leaves.",
    path: "/search?q=in%3Ascheduled",
    see: heading(/Scheduled/),
  },
  {
    id: "select-many",
    title: "Several at once",
    caption: "Picked lines share one bar, and what it does can be undone.",
    path: "/all",
    go: async (p) => {
      await p.locator(".fo-mail").first().waitFor();
      await press(p, "j", "x", "Shift+J", "Shift+J");
    },
    see: (p) => p.getByRole("toolbar", { name: "What to do with these" }),
  },
  {
    id: "search",
    title: "Search in plain words",
    caption: "A sentence is read as terms that can be changed or taken out.",
    path: "/search",
    go: async (p) => {
      await p.getByLabel("Find mail").fill("the contract from Halden");
      await press(p, "Enter");
      await p.locator(".fo-mail").first().waitFor();
    },
    see: (p) => p.getByLabel("What this search looks for"),
    phone: true,
  },
  {
    id: "settings-general",
    title: "Settings",
    caption: "Short questions in one column, each with its answer beside it.",
    path: "/settings",
    see: heading("General"),
    phone: true,
  },
  part(
    "akatsuki",
    "settings-ai",
    "Settings: Akatsuki",
    "Who writes, with which model, and what consent covers.",
  ),
  part(
    "memory",
    "settings-memory",
    "Settings: what it knows",
    "Everything Akatsuki has learned, to correct or to forget.",
  ),
  part(
    "accounts",
    "settings-accounts",
    "Settings: accounts",
    "Mailboxes, sending addresses, signatures and photos.",
  ),
  part("labels", "settings-labels", "Settings: labels", "Labels of each account."),
  part("rules", "settings-rules", "Settings: rules", "Rules written out as sentences."),
  part("plan", "settings-billing", "Settings: plan", "What it costs and where the plan stands."),
  part(
    "people",
    "settings-people",
    "Settings: people",
    "One field to decide about a person or a company; the devices in use follow below.",
  ),
  {
    id: "help",
    title: "Keys",
    caption: "Every key that does something at this moment, and no others.",
    go: async (p) => {
      await answered(p);
      await press(p, "?");
    },
    see: heading("Keys"),
  },
  {
    id: "done",
    title: "Finished",
    caption: "When nobody is waiting, the app says so and shows what was set aside.",
    q: "demo=done",
    see: heading("That’s everyone."),
  },
  {
    id: "ai-writing",
    title: "The answer is being written",
    caption: "The words arrive on the paper while the message can already be read.",
    live: true,
    go: (p) => p.waitForFunction(() => document.querySelector(".fo-editor")?.innerText.trim().length > 25),
    see: (p) => p.locator(".fo-sheet"),
  },
  {
    id: "ai-error",
    title: "The answer could not be written",
    caption: "What happened, with Try again and Write it myself.",
    q: "demo=ai-error",
    see: (p) => button(p, "Try again"),
  },
  {
    id: "ai-off",
    title: "Without AI",
    caption: "The same page with an empty answer and one line that offers to turn writing on.",
    q: "demo=ai-off",
    see: (p) => p.locator(".fo-sheet"),
  },
  {
    id: "offline",
    title: "Offline",
    caption: "Mail stays readable and what you do waits for the connection.",
    q: "demo=offline",
    see: text(/^You are offline\./),
  },
  {
    id: "empty",
    title: "A mailbox without mail",
    caption: "Nothing has arrived yet.",
    q: "demo=empty",
    see: heading(/./),
  },
];

function part(section, id, title, caption) {
  return {
    id,
    title,
    caption,
    path: `/settings/${section}`,
    // What Akatsuki knows is learned a few seconds after the first start.
    go: async (p) => {
      if (section === "memory") await p.waitForTimeout(5500);
      else await p.waitForTimeout(700);
    },
    see: (p) => p.locator(`#set-${section}`),
  };
}

async function connect(p) {
  await heading("Where is your mail?")(p).waitFor();
  await button(p, /Gmail|Google/).click();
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
  const built = spawnSync("pnpm", ["build:mock:focus"], { cwd: WEB, encoding: "utf8" });
  if (built.status !== 0) fail(`The build failed.\n${built.stdout}\n${built.stderr}`);
}
if (await fetch(BASE).catch(() => null)) fail(`Port ${PORT} is taken. Stop what runs there first.`);
const server = spawn(
  process.execPath,
  [join(WEB, "node_modules/vite/bin/vite.js"), "preview", "--outDir", "dist-mock-focus"],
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
    // Nothing should look hovered in a still.
    await page.mouse.move(page.viewportSize().width - 2, 400);
    await shot.see(page).waitFor({ state: "visible" });
    // Fonts, frames and the caret settle; a picture of a moment is taken at once.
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
  process.stdout.write(`${errors.length > 0 ? "FAIL" : "ok  "} ${file}\n`);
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
process.stdout.write(`\n${shots.length} screens in ${dir}\n`);
process.exit(0);
