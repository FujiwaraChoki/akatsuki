// The card under a thumb: to the left is Later, to the right is Done. The word shows under the finger and nothing
// happens before the finger lets go. Sending is never a swipe.
import { type RefObject, type TouchEvent, useRef } from "react";
import { calm } from "./motion.ts";

const REACH = 96;
const SLOPE = 1.4;

export function useSwipe(
  ref: RefObject<HTMLElement | null>,
  does: { later: () => void; done: (() => void) | null },
) {
  const from = useRef<{ x: number; y: number; across: boolean | null } | null>(null);
  const settle = (el: HTMLElement) => {
    const at = el.style.transform;
    el.style.removeProperty("transform");
    if (at && !calm())
      el.animate([{ transform: at }, {}], { duration: 240, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    delete el.dataset.swipe;
    delete el.dataset.armed;
    from.current = null;
  };
  return {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0]!;
      const target = e.target as HTMLElement;
      if (e.touches.length > 1 || target.closest(".fo-dock, input, .fo-editor")) return;
      from.current = { x: t.clientX, y: t.clientY, across: null };
    },
    onTouchMove(e: TouchEvent) {
      const at = from.current;
      const el = ref.current;
      if (!at || !el) return;
      const t = e.touches[0]!;
      const x = t.clientX - at.x;
      const y = t.clientY - at.y;
      if (at.across === null && Math.hypot(x, y) > 10) at.across = Math.abs(x) > Math.abs(y) * SLOPE;
      if (!at.across) return;
      if (x > 0 && !does.done) return;
      el.dataset.swipe = x < 0 ? "later" : "done";
      if (Math.abs(x) > REACH) {
        if (!el.dataset.armed) navigator.vibrate?.(8);
        el.dataset.armed = "true";
      } else delete el.dataset.armed;
      el.style.transform = `translateX(${x}px)`;
    },
    onTouchEnd() {
      const el = ref.current;
      if (!el || !from.current) return;
      const way = el.dataset.armed ? el.dataset.swipe : null;
      // Done takes the card from where the thumb left it; Later asks first, so the card goes back.
      if (way === "done") does.done?.();
      settle(el);
      if (way === "later") does.later();
    },
    onTouchCancel() {
      if (ref.current) settle(ref.current);
    },
  };
}

/** Paper under a thumb: across it, from one answer to the next. */
export function useSwipeAcross(step: (by: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: TouchEvent) {
      from.current = e.touches.length === 1 ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } : null;
    },
    onTouchEnd(e: TouchEvent) {
      const at = from.current;
      const t = e.changedTouches[0];
      from.current = null;
      if (!at || !t || window.getSelection()?.isCollapsed === false) return;
      const x = t.clientX - at.x;
      if (Math.abs(x) > 56 && Math.abs(x) > Math.abs(t.clientY - at.y) * 2) step(x < 0 ? 1 : -1);
    },
  };
}
