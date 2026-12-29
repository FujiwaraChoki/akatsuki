<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Akatsuki redesign: Focus and Page side by side</title>
<style>
:root {
  color-scheme: light dark;
  --ink: var(--foreground, light-dark(#171717, #ededed));
  --paper: var(--background, light-dark(#fff, #0a0a0a));
  --subtle: var(--muted-foreground, light-dark(#666, #a1a1a1));
  --line: var(--border, light-dark(#eaeaea, #2e2e2e));
  --fill: light-dark(#f4f4f4, #1c1c1c);
  --link: var(--viz-series-1, light-dark(#c1272d, #ff8a8a));
}
:root[data-theme=dark] { color-scheme: dark }
:root[data-theme=light] { color-scheme: light }
* { box-sizing: border-box }
body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.6 var(--font-sans, Geist, system-ui, sans-serif); overflow-wrap: break-word }
.wrap { max-width: 1520px; margin: auto; padding: 0 clamp(16px, 3vw, 40px) }
.text { max-width: 720px }
header { padding-top: clamp(28px, 6vw, 72px) }
h1, h2, h3 { line-height: 1.2; letter-spacing: -.025em; font-weight: 600; margin: 0 }
h1 { font-size: clamp(28px, 4.5vw, 44px); margin-bottom: 16px }
h2 { font-size: 22px; margin: 56px 0 12px }
h3 { font-size: 16px }
p, ul { margin: 0 0 12px }
ul { padding-left: 1.2em }
li { margin-bottom: 6px }
.lead { font-size: 17px }
small, .soft { color: var(--subtle); font-size: 13px }
a { color: inherit; text-underline-offset: 3px }
table { width: 100%; max-width: 1000px; border-collapse: collapse; margin: 12px 0 }
th, td { padding: 11px 20px 11px 0; border-bottom: 1px solid var(--line); vertical-align: top; text-align: left }
thead th { font-weight: 600 }
tbody th { font-weight: 400; color: var(--subtle); width: 21% }
code, pre { font: 13px/1.6 var(--font-mono, ui-monospace, monospace) }
pre { overflow: auto; padding: 14px 16px; margin: 8px 0 16px; background: var(--fill); border-radius: 10px }

.bar { position: sticky; top: 0; z-index: 5; margin-top: 56px; background: var(--paper); border-block: 1px solid var(--line) }
.bar .wrap { display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; padding-block: 10px }
.pick { display: flex; background: var(--fill); border-radius: 9px; padding: 3px }
.pick button { all: unset; box-sizing: border-box; padding: 5px 13px; border-radius: 7px; font-size: 14px; cursor: pointer; color: var(--subtle) }
.pick button[aria-pressed=true] { background: var(--paper); color: var(--ink); box-shadow: 0 1px 2px #0002 }
button:focus-visible, .shot:focus-visible, select:focus-visible { outline: 2px solid var(--link); outline-offset: 2px }
select { font: inherit; font-size: 14px; color: inherit; background: var(--fill); border: 0; border-radius: 9px; padding: 7px 10px; max-width: 100% }
#note { margin-left: auto }

.group > h2 { padding-top: 8px }
.screen { padding: 24px 0 36px; border-top: 1px solid var(--line); scroll-margin-top: 64px }
.screen h3 { margin-bottom: 14px }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(12px, 2vw, 28px) }
figure { margin: 0; min-width: 0 }
figcaption { font-size: 13px; color: var(--subtle); margin-bottom: 8px; min-height: 3.2em }
figcaption b { color: var(--ink); font-weight: 600; display: block }
.shot { all: unset; display: block; cursor: zoom-in; border-radius: 12px; overflow: hidden; border: 1px solid var(--line); background: var(--fill) }
.shot img { display: block; width: 100%; height: auto }
.narrow .shot { border-radius: 26px; max-width: 340px }
.none { border: 1px dashed var(--line); border-radius: 12px; padding: 28px 20px; color: var(--subtle); font-size: 13px }
@media (max-width: 760px) {
  .pair.wide { grid-template-columns: 1fr }
  .screen { scroll-margin-top: 112px }
  .narrow .shot { border-radius: 14px }
  #note { margin-left: 0 }
}

dialog { border: 0; padding: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; background: #0a0a0af5; color: #ededed }
dialog::backdrop { background: #000c }
.view { height: 100%; display: grid; grid-template-rows: auto 1fr; padding: 14px 18px 18px; gap: 12px }
.view p { margin: 0; font-size: 14px; display: flex; gap: 6px 18px; flex-wrap: wrap; align-items: center }
.view p span { color: #a1a1a1; flex: 1 1 200px }
.view button { all: unset; cursor: pointer; padding: 4px 10px; border-radius: 7px; background: #2a2a2a; font-size: 13px }
.view img { max-width: 100%; max-height: 100%; min-height: 0; margin: auto; border-radius: 10px; object-fit: contain }
</style>
</head>
<body>
<header class="wrap">
  <div class="text">
    <h1>Akatsuki, remade twice</h1>
    <p class="lead">Two complete redesigns, each on web and iPhone, in the colours Akatsuki already has. In both, every
      message that needs you arrives with its answer written. Writing it yourself is a button.</p>
    <p class="lead"><b>My pick is Focus,</b> with Page’s command line added to it. Focus opens on the first answer, so the
      first thing you can do is press Send. Page is the more original of the two and the nicer one to read, but every
      answer is one step further away.</p>
    <p class="soft">23 December 2026. {{SCREENS}} screens, {{COUNT}} pictures, all taken from the running apps with an
      invented mailbox. Nothing is committed, pushed or deployed.</p>
  </div>

  <h2>What sets them apart</h2>
  <table>
    <thead><tr><td></td><th>Focus</th><th>Page</th></tr></thead>
    <tbody>
      <tr><th>The idea</th><td>A short run of decisions, one person at a time.</td><td>Your day written as a page of prose. Each sentence is a conversation.</td></tr>
      <tr><th>When you open it</th><td>The first person, what they want, and your answer, ready to send.</td><td>Who needs you and why, in one paragraph.</td></tr>
      <tr><th>To change an answer</th><td>Pick another of three answers, or say what to change.</td><td>The same, through one line that also archives, finds and writes.</td></tr>
      <tr><th>When you act</th><td>The next person comes up.</td><td>The sentence turns into the past: “You told Ravi yes.”</td></tr>
      <tr><th>To write by hand</th><td>“Write it myself”, under every answer.</td><td>“Write it myself”, beside every answer.</td></tr>
      <tr><th>Type</th><td>Geist only, one raised sheet of paper.</td><td>Instrument Serif for the page, Geist for the mail.</td></tr>
      <tr><th>Best at</th><td>Getting through mail quickly.</td><td>Understanding the day, and doing many things with one sentence.</td></tr>
      <tr><th>Weak at</th><td>An overview. You see names, not a summary, until you open All mail. It has no command line.</td><td>Speed. On a small laptop or a phone browser you may scroll to reach Send.</td></tr>
    </tbody>
  </table>
</header>

<div class="bar">
  <div class="wrap">
    <div class="pick" role="group" aria-label="Device" id="platform">
      <button type="button" value="web">Web</button><button type="button" value="ios">iPhone</button><button type="button" value="phone">Phone browser</button>
    </div>
    <div class="pick" role="group" aria-label="Theme" id="theme">
      <button type="button" value="light">Light</button><button type="button" value="dark">Dark</button>
    </div>
    <select id="jump" aria-label="Go to a screen"></select>
    <small id="note"></small>
  </div>
</div>
<main class="wrap" id="screens"></main>

<section class="wrap">
  <h2>Try them</h2>
  <div class="text">
    <p>Run these in <code>~/Work/akatsuki-redesign</code>. They use the invented mailbox, so nothing is really sent.</p>
<pre>pnpm --filter @akatsuki/web dev:focus     # Focus on the web
pnpm --filter @akatsuki/web dev:page      # Page on the web
pnpm --filter @akatsuki/mobile web:focus  # Focus for iPhone, in a browser
pnpm --filter @akatsuki/mobile web:page   # Page for iPhone, in a browser</pre>
    <p>Add <code>?demo=signedout</code>, <code>onboarding</code>, <code>ai-off</code>, <code>offline</code> or
      <code>empty</code> to the address to see those states. The current interface is still the default.</p>
  </div>
  <h2>What has not been proven</h2>
  <div class="text">
    <ul>
      <li><b>Real mail and real AI.</b> Everything ran on the invented mailbox with prepared answers. Signing in with
        Google or Microsoft, IMAP, sending, billing and real writing speed still need a test.</li>
      <li id="ios-proof"></li>
      <li><b>Other browsers.</b> Only Chromium was used, not Safari or Firefox.</li>
      <li><b>Screen readers and large text.</b> Keyboard use, names and roles were checked. VoiceOver and large text sizes
        were not.</li>
      <li><b>Left out of both on purpose:</b> split inbox tabs and list density. Focus and Page sort the mail themselves.</li>
    </ul>
  </div>
  <p style="height:48px"></p>
</section>

<dialog id="zoom" aria-label="Enlarged screen">
  <div class="view">
    <p><b id="zt"></b><span id="zc"></span><button type="button" id="zv">Other version (space)</button><button type="button" id="zx">Close</button></p>
    <img id="zi" alt="">
  </div>
</dialog>

<script type="application/json" id="data">{{DATA}}</script>
<script type="application/json" id="images">{{IMAGES}}</script>
<script>
const D = JSON.parse(document.getElementById("data").textContent);
const I = JSON.parse(document.getElementById("images").textContent);
const V = { focus: "Focus", page: "Page" };
const $ = (id) => document.getElementById(id);
const state = { platform: "web", theme: "light" };
const key = (v, id) => `${v}/${state.platform}/${state.platform === "phone" ? "light" : state.theme}/${id}`;
const src = (k) => "data:image/webp;base64," + I[k];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const simulator = D.source.focus === "simulator" && D.source.page === "simulator";
$("ios-proof").innerHTML = simulator
  ? "<b>A real iPhone.</b> The iPhone pictures are from Apple’s simulator. Touch, haptics and notifications were not tried on a device."
  : "<b>The iPhone apps as they are now.</b> Both were built and run in Apple’s simulator, but the last round of polish was only seen in a browser, and so are the iPhone pictures here. They show the layout, not Apple’s glass, status bar or keyboard.";
let shown = [];

function draw() {
  for (const g of ["platform", "theme"])
    for (const b of $(g).children) b.setAttribute("aria-pressed", String(b.value === state[g]));
  $("theme").style.visibility = state.platform === "phone" ? "hidden" : "";
  $("note").textContent = state.platform === "ios" ? (simulator ? "Apple’s simulator" : "Browser renders, not the simulator") : "";
  const root = $("screens"), jump = $("jump");
  root.replaceChildren(); jump.replaceChildren(el("option", { textContent: "Go to a screen", value: "" }));
  shown = [];
  for (const [title, ids] of D.groups) {
    const here = ids.filter((id) => I[key("focus", id)] || I[key("page", id)]);
    if (!here.length) continue;
    const box = el("section", { className: "group" }, el("h2", { textContent: title }));
    const opts = el("optgroup", { label: title });
    for (const id of here) {
      opts.append(el("option", { value: id, textContent: D.names[id] }));
      const pair = el("div", { className: "pair " + (state.platform === "web" ? "wide" : "narrow") });
      for (const v of ["focus", "page"]) {
        const k = key(v, id), caption = D.captions[`${v}/${state.platform}/${id}`] ?? "";
        if (!I[k]) { pair.append(el("figure", {}, el("figcaption", {}, el("b", { textContent: V[v] })), el("div", { className: "none", textContent: id === "command-plan" ? "Focus has no command line." : "Not pictured separately in this version." }))); continue; }
        const n = shown.push({ id, v }) - 1;
        const b = el("button", { type: "button", className: "shot", onclick: () => zoom(n) }, el("img", { src: src(k), loading: "lazy", decoding: "async", alt: `${V[v]}: ${D.names[id]}. ${caption}` }));
        b.setAttribute("aria-label", `Enlarge ${V[v]}: ${D.names[id]}`);
        pair.append(el("figure", {}, el("figcaption", {}, el("b", { textContent: V[v] }), caption), b));
      }
      box.append(el("article", { className: "screen", id: "s-" + id }, el("h3", { textContent: D.names[id] }), pair));
    }
    jump.append(opts); root.append(box);
  }
}

let at = 0;
function zoom(n) {
  at = (n + shown.length) % shown.length;
  const { id, v } = shown[at];
  $("zt").textContent = `${V[v]}, ${D.names[id].toLowerCase()}`;
  $("zc").textContent = D.captions[`${v}/${state.platform}/${id}`] ?? "";
  $("zi").src = src(key(v, id)); $("zi").alt = `${V[v]}: ${D.names[id]}`;
  $("zv").disabled = other() < 0;
  if (!$("zoom").open) $("zoom").showModal();
}
const other = () => shown.findIndex((s) => s.id === shown[at].id && s.v !== shown[at].v);
$("zv").onclick = () => other() >= 0 && zoom(other());
$("zx").onclick = () => $("zoom").close();
$("zi").onclick = () => $("zoom").close();
$("zoom").addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") zoom(at + 1);
  else if (e.key === "ArrowLeft") zoom(at - 1);
  else if (e.key === " ") { e.preventDefault(); $("zv").click(); }
});
/** Keep the screen that is being looked at in place when the device or theme changes. */
function change(g, value) {
  const top = [...document.querySelectorAll(".screen")].find((s) => s.getBoundingClientRect().bottom > 120);
  const started = top && top.getBoundingClientRect().top < innerHeight / 2;
  const id = top?.id; state[g] = value; draw();
  if (started) document.getElementById(id)?.scrollIntoView();
}
for (const g of ["platform", "theme"]) $(g).onclick = (e) => e.target.value && change(g, e.target.value);
$("jump").onchange = (e) => { document.getElementById("s-" + e.target.value)?.scrollIntoView(); e.target.value = ""; };
draw();
</script>
</body>
</html>
