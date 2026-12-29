// From one person to the next. What leaves is a copy of what was on screen, laid over the page and thrown the way it
// went: a sent reply lifts off, "later" slides to the left, "done" to the right. The next person is in place and
// usable from the first frame; only its appearance takes the 280 ms. Any new move ends the one before.
import { type RefObject, useLayoutEffect, useRef } from "react";
import { bodyOfFrame } from "./frames.ts";

export type Way = "send" | "later" | "done" | "next" | "back";

export const RISE_MS = 280;
const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const OUT: Record<Way, Keyframe> = {
  send: { transform: "translateY(-96px) scale(0.985)", opacity: 0 },
  later: { transform: "translateX(-96px)", opacity: 0 },
  done: { transform: "translateX(96px)", opacity: 0 },
  next: { transform: "translateY(-16px)", opacity: 0 },
  back: { transform: "translateY(16px)", opacity: 0 },
};

/** On a phone the whole card is thrown off the deck, and the next one was lying under it. */
const OFF: Record<Way, Keyframe> = {
  send: { transform: "translateY(-48%)", opacity: 0 },
  later: { transform: "translateX(-110%)" },
  done: { transform: "translateX(110%)" },
  next: { transform: "translateX(-110%)" },
  back: { transform: "translateX(110%)" },
};
const isCard = (stage: Element) => getComputedStyle(stage).position === "fixed";

export const calm = () =>
  typeof matchMedia !== "function" ||
  matchMedia("(prefers-reduced-motion: reduce)").matches ||
  typeof Element.prototype.animate !== "function";

let way: Way | null = null;
let ghost: HTMLElement | null = null;

/** Call it right before the state changes. */
export function leave(by: Way): void {
  way = by;
  ghost?.remove();
  ghost = null;
  const stage = document.querySelector<HTMLElement>(".fo-stage");
  if (!stage || calm()) return;
  const box = stage.getBoundingClientRect();
  const copy = stage.cloneNode(true) as HTMLElement;
  // A frame would load again in the copy: its content is drawn directly instead.
  const frames = stage.querySelectorAll("iframe");
  copy.querySelectorAll("iframe").forEach((f, i) => {
    f.replaceWith(bodyOfFrame(frames[i]!));
  });
  for (const el of copy.querySelectorAll("[id]")) el.removeAttribute("id");
  copy.classList.add("fo-ghost");
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    transform: "",
  });
  document.body.append(copy);
  // A phone's card has a height of its own, and its words scroll inside it.
  const words = stage.querySelector(".fo-stage__words");
  const same = copy.querySelector(".fo-stage__words");
  const card = isCard(stage);
  if (card) copy.style.height = `${box.height}px`;
  if (words && same) same.scrollTop = words.scrollTop;
  ghost = copy;
  // On a desk only the paper is thrown, and the words around it are gone at once.
  const paper = (!card && copy.querySelector<HTMLElement>(".fo-sheet")) || copy;
  const move = paper.animate([{}, (card ? OFF : OUT)[by]], {
    duration: RISE_MS,
    easing: EASE,
    fill: "forwards",
  });
  if (paper !== copy)
    for (const el of [...copy.children, ...paper.parentElement!.children])
      if (!el.contains(paper))
        el.animate([{}, { opacity: 0 }], { duration: 80, easing: "linear", fill: "forwards" });
  const gone = () => {
    copy.remove();
    if (ghost === copy) ghost = null;
  };
  move.finished.then(gone, gone);
}

/** The stage of `key` comes in when `key` changes, from the side the last move opened. */
export function useRise(ref: RefObject<HTMLElement | null>, key: string | null): void {
  const before = useRef<string | null>(null);
  useLayoutEffect(() => {
    const first = before.current === null;
    const by = way;
    before.current = key;
    way = null;
    window.scrollTo(0, 0);
    const words = ref.current?.querySelector(".fo-stage__words");
    if (words) words.scrollTop = 0;
    // The button that was pressed is gone with the person: the keyboard and a screen reader go on at the next one.
    if (by && document.activeElement === document.body)
      ref.current?.querySelector<HTMLElement>("h1[tabindex]")?.focus({ preventScroll: true });
    if (!ref.current || calm() || (first && !by)) return;
    const from =
      by === "back" ? "translateY(-24px)" : by === "next" ? "translateY(16px)" : "translateY(40px)";
    if (isCard(ref.current)) {
      ref.current.animate([{ transform: "scale(0.96) translateY(8px)" }, { transform: "none" }], {
        duration: RISE_MS,
        easing: EASE,
      });
      return;
    }
    ref.current.animate(
      [
        { transform: from, opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      {
        duration: 240,
        delay: 80,
        easing: EASE,
        fill: "backwards",
      },
    );
  }, [key, ref]);
}
