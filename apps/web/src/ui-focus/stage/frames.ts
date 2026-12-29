// Mail frames cannot be copied: a cloned iframe loads its page again and flashes. For the short copy that leaves the
// screen, the same prepared (sanitised) HTML is drawn in an inert shadow root, as mail/MessageFrame.tsx does to
// measure it.
import { frameCss, measurementHtml } from "../../mail/bodyHtml.ts";

interface FrameContent {
  html: string;
  mode: "light" | "dark";
  paper: boolean;
}
const contents = new Map<string, FrameContent>();

/** Remembers what a frame shows, by its title. */
export function rememberFrame(title: string, content: FrameContent): () => void {
  contents.set(title, content);
  return () => {
    if (contents.get(title) === content) contents.delete(title);
  };
}

export function bodyOfFrame(frame: HTMLIFrameElement): HTMLElement {
  const box = document.createElement("div");
  box.style.cssText = `height:${frame.offsetHeight}px;overflow:hidden;contain:strict`;
  const content = contents.get(frame.title);
  if (!content || typeof box.attachShadow !== "function") return box;
  const root = box.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>${frameCss(".m", content.mode, content.paper)}</style><div class="m">${measurementHtml(content.html)}</div>`;
  return box;
}
