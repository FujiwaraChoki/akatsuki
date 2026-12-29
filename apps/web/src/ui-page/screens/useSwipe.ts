// A sentence swiped to the left on a phone shows Later and Archive under it. Up and down still scrolls.
import { type PointerEvent, useRef, useState } from "react";

const FAR = 44;

export function useSwipe(enabled: boolean) {
  const [open, setOpen] = useState(false);
  const from = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);
  return {
    open,
    close: () => setOpen(false),
    /** True once after a swipe, so that letting go does not also open the sentence. */
    swallow: () => {
      const was = swiped.current;
      swiped.current = false;
      return was;
    },
    on: enabled
      ? {
          onPointerDown: (e: PointerEvent) => {
            swiped.current = false;
            from.current = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
          },
          onPointerMove: (e: PointerEvent) => {
            const f = from.current;
            if (!f || f.id !== e.pointerId) return;
            const dx = e.clientX - f.x;
            const dy = Math.abs(e.clientY - f.y);
            if (dy > 24 && dy > Math.abs(dx)) from.current = null;
            else if (Math.abs(dx) > FAR && Math.abs(dx) > dy * 2) {
              from.current = null;
              swiped.current = true;
              setOpen(dx < 0);
            }
          },
          onPointerUp: () => {
            from.current = null;
          },
          onPointerCancel: () => {
            from.current = null;
          },
        }
      : {},
  };
}
