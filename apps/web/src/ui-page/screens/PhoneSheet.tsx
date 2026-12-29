// On a phone a conversation is a sheet of the same paper, grown from its sentence. Dragging it down folds it back.

import { personFor, plainSentence } from "@akatsuki/pilot";
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBackend } from "../../backend/context.tsx";
import type { ThreadId } from "../../backend/types.ts";
import { reducedMotion } from "../kit/motion.ts";
import { typeset } from "../kit/text.ts";
import { Word } from "../kit/Word.tsx";
import { useMail } from "../state/mail.tsx";
import { Conversation } from "./Conversation.tsx";

const FOLD_AT = 120;

export function PhoneSheet({ threadId, onClose }: { threadId: string | null; onClose: () => void }) {
  const [id, setId] = useState(threadId);
  const [state, setState] = useState<"in" | "open" | "out">("in");
  const ref = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState("");
  const from = useRef<DOMRect | null>(null);

  const sentenceOf = (t: string) =>
    document.querySelector<HTMLElement>(`.pa-page [data-thread="${CSS.escape(t)}"]`);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a conversation opens or folds
  useLayoutEffect(() => {
    if (threadId) {
      const el = sentenceOf(threadId);
      from.current = el?.getBoundingClientRect() ?? null;
      setTitle(el?.classList.contains("pa-s") ? (el.textContent ?? "") : "");
      setId(threadId);
      setState("in");
      const t = requestAnimationFrame(() => requestAnimationFrame(() => setState("open")));
      return () => cancelAnimationFrame(t);
    }
    if (id) {
      from.current = sentenceOf(id)?.getBoundingClientRect() ?? from.current;
      setState("out");
      const t = setTimeout(() => setId(null), reducedMotion() ? 0 : 300);
      return () => clearTimeout(t);
    }
  }, [threadId]);

  // The page behind does not scroll along.
  const shown = id !== null;
  useEffect(() => {
    if (!shown) return;
    const { style } = document.documentElement;
    const was = style.overflow;
    style.overflow = "hidden";
    return () => {
      style.overflow = was;
    };
  }, [shown]);

  // The page behind is out of reach for VoiceOver and Tab. The command line stays: it belongs to the sheet too.
  // Folding hands the focus back to the sentence.
  useEffect(() => {
    const sheet = ref.current;
    if (!threadId || !shown || !sheet) return;
    const behind = [
      ...[...(sheet.parentElement?.children ?? [])].filter((x) => x !== sheet),
      ...document.querySelectorAll(".pa-top"),
    ].filter((x): x is HTMLElement => x instanceof HTMLElement && !x.inert);
    for (const x of behind) x.inert = true;
    return () => {
      const inSheet = sheet.contains(document.activeElement) || document.activeElement === document.body;
      for (const x of behind) x.inert = false;
      if (inSheet)
        document
          .querySelector<HTMLElement>(`.pa-page [data-thread="${CSS.escape(threadId)}"]`)
          ?.focus({ preventScroll: true });
    };
  }, [threadId, shown]);

  const drag = useRef<{ y: number; by: number } | null>(null);
  const onDown = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as Element).closest("button")) return;
    drag.current = { y: e.clientY, by: 0 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !ref.current) return;
    d.by = Math.max(0, e.clientY - d.y);
    ref.current.style.translate = `0 ${d.by}px`;
    ref.current.style.transitionProperty = "none";
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !ref.current) return;
    ref.current.style.removeProperty("transition-property");
    ref.current.style.removeProperty("translate");
    if (d.by > FOLD_AT) onClose();
  };

  const { myEmails } = useMail();
  const row = useBackend().useThread(id as ThreadId | null)?.thread;
  if (!id) return null;
  const r = from.current;
  const clip =
    state === "open" || !r
      ? "inset(0 0 0 0)"
      : `inset(${Math.max(0, r.top - 8)}px 12px ${Math.max(0, window.innerHeight - r.bottom - 8)}px 12px)`;
  return (
    <div
      ref={ref}
      className="pa-phone"
      data-state={state}
      style={{ clipPath: clip }}
      role="dialog"
      aria-label={title || "Conversation"}
    >
      <header
        className="pa-phone__head"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <span className="pa-phone__grip" aria-hidden="true" />
        <Word onClick={onClose}>Fold</Word>
      </header>
      <div className="pa-phone__body">
        <p className="pa-phone__title">
          {title || (row ? typeset(plainSentence(row, personFor(row, myEmails))) : "")}
        </p>
        <Conversation key={id} threadId={id} onDone={onClose} />
      </div>
    </div>
  );
}
