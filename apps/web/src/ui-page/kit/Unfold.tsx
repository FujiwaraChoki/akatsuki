// The page parts and closes again. The content stays mounted until it has closed, so it can be interrupted.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { reducedMotion } from "./motion.ts";

export function Unfold({
  open,
  children,
  className,
  onClosed,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  onClosed?: () => void;
}) {
  const [state, setState] = useState<"closed" | "opening" | "open" | "gone">(open ? "opening" : "gone");
  const el = useRef<HTMLDivElement>(null);
  // What was last inside: it is still shown while it closes.
  const last = useRef(children);
  if (open) last.current = children;
  const closed = useRef(onClosed);
  closed.current = onClosed;

  useLayoutEffect(() => {
    if (open) {
      setState((s) => (s === "open" ? s : "opening"));
      if (reducedMotion()) return setState("open");
      const node = el.current;
      if (node) {
        node.dataset.state = "closed";
        void node.offsetHeight;
        node.dataset.state = "opening";
      }
      const t = setTimeout(() => setState("open"), 300);
      return () => clearTimeout(t);
    }
    setState((s) => (s === "gone" ? s : "closed"));
    const t = setTimeout(
      () => {
        setState("gone");
        closed.current?.();
      },
      reducedMotion() ? 0 : 290,
    );
    return () => clearTimeout(t);
  }, [open]);

  if (state === "gone" && !open) return null;
  return (
    <div ref={el} className={`pa-unfold ${className ?? ""}`} data-state={state} inert={!open}>
      <div className="pa-unfold__in">{open ? children : last.current}</div>
    </div>
  );
}
