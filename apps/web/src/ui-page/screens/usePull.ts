// Pull the page down on a phone to have today written again from what is in the mailbox now.
import { useEffect, useRef, useState } from "react";

const FAR = 72;
const MOST = 104;

export function usePull(enabled: boolean, onPull: () => void): { by: number; words: string | null } {
  const [by, setBy] = useState(0);
  const [asked, setAsked] = useState(false);
  const act = useRef(onPull);
  act.current = onPull;
  useEffect(() => {
    if (!enabled) return;
    let from: number | null = null;
    let now = 0;
    const start = (e: TouchEvent) => {
      from =
        window.scrollY <= 0 &&
        e.touches.length === 1 &&
        !(e.target as Element).closest?.(".pa-line, .pa-layer")
          ? e.touches[0]!.clientY
          : null;
      now = 0;
    };
    const move = (e: TouchEvent) => {
      if (from === null) return;
      const d = e.touches[0]!.clientY - from;
      if (window.scrollY > 0 || d < 0) {
        from = null;
        now = 0;
        setBy(0);
        return;
      }
      now = d < 12 ? 0 : Math.min(MOST, (d - 12) * 0.5);
      setBy(now);
    };
    const end = () => {
      if (now >= FAR) {
        act.current();
        setAsked(true);
        setTimeout(() => setAsked(false), 1600);
      }
      from = null;
      now = 0;
      setBy(0);
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
    };
  }, [enabled]);
  return {
    by,
    words: asked
      ? "Looking for new mail"
      : by >= FAR
        ? "Let go to write today again"
        : by > 24
          ? "Pull to write today again"
          : null,
  };
}
