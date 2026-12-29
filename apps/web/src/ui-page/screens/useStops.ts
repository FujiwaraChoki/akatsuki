// The arrow keys on any page made of sentences or entries, and what they stand on.
import type { RefObject } from "react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { reducedMotion } from "../kit/motion.ts";
import { chooseByKeys } from "../state/keys.ts";

export function useStops(page: RefObject<HTMLElement | null>) {
  return {
    move(by: 1 | -1): void {
      chooseByKeys();
      const all = [...(page.current?.querySelectorAll<HTMLElement>("[data-pa-stop]") ?? [])];
      const at = all.indexOf(document.activeElement?.closest<HTMLElement>("[data-pa-stop]") as HTMLElement);
      const next = at < 0 ? (by === 1 ? all[0] : all[all.length - 1]) : all[at + by];
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    },
    /** The conversation the focus is on. */
    current: (): string | null =>
      document.activeElement?.closest<HTMLElement>("[data-thread]")?.dataset.thread ?? null,
  };
}

const LINE_ABOVE = 48;
/** Brings what was opened to where it can be read, and only when it is not there already. */
export function useKeepInView(root: RefObject<HTMLElement | null>, open: string | null) {
  const last = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = open ?? last.current;
    const folding = !open;
    last.current = open;
    if (!id) return;
    const el = root.current?.querySelector<HTMLElement>(`[data-thread="${CSS.escape(id)}"]`);
    if (!el) return;
    const top = el.getClientRects()[0]?.top ?? 0;
    const behavior = reducedMotion() ? "auto" : "smooth";
    // Their letter and the answer under it should be on screen without looking for them. What stays above is one
    // whole line, never the lower half of one.
    if (folding ? top < 72 : top < LINE_ABOVE || top > window.innerHeight * 0.2)
      window.scrollBy?.({ top: top - LINE_ABOVE, behavior });
  }, [root, open]);
}

/** The same for the list behind a few words: it should not unfold below the edge of the screen. */
export function useListInView(root: RefObject<HTMLElement | null>, list: string | null) {
  useLayoutEffect(() => {
    if (!list) return;
    const top = root.current?.querySelector("[data-on]")?.getClientRects()[0]?.top ?? 0;
    if (top > window.innerHeight * 0.4)
      window.scrollBy?.({ top: top - LINE_ABOVE, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [root, list]);
}

/**
 * When the page changes under a pointer that does not move, the sentence that happens to land there is not meant:
 * `data-still` holds back what hovering does until the pointer moves by itself.
 */
export function useStillPointer(page: RefObject<HTMLElement | null>, changes: readonly unknown[]) {
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` are what moves the page
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = page.current;
    if (!el) return;
    el.dataset.still = "";
    let from: { x: number; y: number } | null = null;
    // Browsers report a pointer that rests when what is under it changes; only a distance is a movement.
    const onMove = (e: PointerEvent) => {
      from ??= { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 4) return;
      done();
    };
    const done = () => {
      delete el.dataset.still;
      window.removeEventListener("pointermove", onMove);
    };
    window.addEventListener("pointermove", onMove);
    return done;
  }, [page, ...changes]);
}

/** Folding hands the focus back to what was open, unless it has gone somewhere else already. */
export function useFocusBack(page: RefObject<HTMLElement | null>, open: string | null, off: boolean) {
  const before = useRef<string | null>(null);
  useEffect(() => {
    const was = before.current;
    before.current = open;
    if (!was || open || off) return;
    const el = page.current?.querySelector<HTMLElement>(`[data-thread="${CSS.escape(was)}"]`);
    if (document.activeElement === document.body || page.current?.contains(document.activeElement))
      el?.focus({ preventScroll: true });
  }, [page, open, off]);
}

/**
 * Dealing with a conversation writes its sentence anew, and the focus would go down with the old one. It moves to the
 * new sentence, so that the arrows go on from there and a screen reader stays in its place.
 */
export function useKeepFocus(page: RefObject<HTMLElement | null>) {
  const on = useRef<{ el: HTMLElement; id: string } | null>(null);
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const onFocus = (e: FocusEvent) => {
      const stop = (e.target as Element).closest<HTMLElement>("[data-thread]");
      on.current = stop ? { el: stop, id: stop.dataset.thread ?? "" } : null;
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, [page]);
  // After every render: what is written anew is there at once or a moment later.
  useLayoutEffect(() => {
    const was = on.current;
    if (!was || was.el.isConnected || document.activeElement !== document.body) return;
    page.current
      ?.querySelector<HTMLElement>(`[data-thread="${CSS.escape(was.id)}"]`)
      ?.focus({ preventScroll: true });
  });
}

/** The conversation itself, the command line, menus and sheets, and everything that can be pressed. */
const KEEPS_OPEN =
  ".pa-conv, .pa-line, .pa-top, .pa-layer, a, button, input, textarea, [role='button'], [data-sentence]";

/** A press on the pale page or beside it folds what is open; choosing words with the mouse does not. */
export function useFoldOutside(open: boolean, fold: () => void) {
  const latest = useRef(fold);
  latest.current = fold;
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const el = e.target as Element;
      // What was pressed may be gone by now: then it was something of ours.
      if (!el.isConnected || el.closest(KEEPS_OPEN) || window.getSelection()?.toString()) return;
      latest.current();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [open]);
}

/** Calls `load` while the end of the list is near. */
export function useNearEnd(more: boolean, load: () => void): RefObject<HTMLDivElement | null> {
  const end = useRef<HTMLDivElement>(null);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    const el = end.current;
    if (!el || !more || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((x) => x.some((i) => i.isIntersecting) && latest.current(), {
      rootMargin: "800px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [more]);
  return end;
}
