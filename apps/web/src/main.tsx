import { color } from "@akatsuki/tokens";
import { createConvexBackend } from "./backend/convex.tsx";
import type { Backend } from "./backend/types.ts";
import { originOf, readEnv } from "./env.ts";
import { currentUi, loadUi } from "./ui.ts";

declare const __AKATSUKI_MOCK__: boolean;

/** The tab icon: the logo, a red dot, drawn from the tokens (no hard-coded palette). */
function setFavicon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="${color.light.accent}"/></svg>`;
  const link = document.createElement("link");
  link.rel = "icon";
  link.type = "image/svg+xml";
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  document.head.appendChild(link);
  // The in-app mark is the same dot, in the light accent in both themes (the dark accent is too dark
  // on the dark background to read as the logo).
  document.documentElement.style.setProperty("--ak-dot", color.light.accent);
}

/** Shown by a build without its URLs, in the styles of whichever UI it carries. */
function configError(root: HTMLElement) {
  const main = document.createElement("main");
  main.className = "ak-fatal";
  const title = document.createElement("h1");
  title.className = "ak-heading ak-heading--heading";
  title.textContent = "This build is not configured.";
  const text = document.createElement("p");
  text.textContent =
    "Set VITE_CONVEX_URL and VITE_CONVEX_SITE_URL (and VITE_SYNC_URL) when building the web app. See docs/DEV.md.";
  main.append(title, text);
  root.replaceChildren(main);
}

async function start() {
  setFavicon();
  const env = readEnv();
  const root = document.getElementById("root")!;
  const ui = currentUi();
  let backend: Backend | null = null;
  let syncOrigin = originOf(env.syncUrl);
  if (__AKATSUKI_MOCK__ && env.backend === "mock") {
    const { startDemo } = await import("./backend/mock/demo.ts");
    backend = await startDemo(ui);
    syncOrigin = window.location.origin;
  } else if (env.convexUrl && env.convexSiteUrl) backend = createConvexBackend(env);

  const { mount } = await loadUi(ui);
  if (backend) mount(root, { backend, syncOrigin });
  else configError(root);
}

void start();
