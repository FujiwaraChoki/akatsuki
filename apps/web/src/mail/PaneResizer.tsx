// The divider between the list and the reader (three panes, 1100px and up). Drag it, or focus it and use the arrow
// keys; double-click or Enter puts the reader back to its default width (clamp(420px, 38vw, 720px)). The width is
// per device (localStorage) and is set on the shell as --ak-reading-width, clamped in CSS so a narrower window
// never squeezes the list under LIST_MIN. Drags write the style directly and save on release, so MailApp does not
// re-render per pointer move.
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";

const KEY = "ak:reading-width";
export const READING_MIN = 360;
export const LIST_MIN = 320;
const STEP = 16;

/** The CSS value for a chosen width: never under READING_MIN, never leaving the list under LIST_MIN. */
export function readingWidthCss(px: number): string {
  return `clamp(${READING_MIN}px, ${Math.round(px)}px, calc(100% - var(--ak-sidebar-width) - ${LIST_MIN}px))`;
}

function stored(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function save(px: number | null) {
  try {
    if (px === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(Math.round(px)));
  } catch {
    /* storage off: the width lasts for this page */
  }
}

function apply(shell: HTMLElement, px: number | null) {
  if (px === null) shell.style.removeProperty("--ak-reading-width");
  else shell.style.setProperty("--ak-reading-width", readingWidthCss(px));
}

const shellOf = (el: HTMLElement | null) => el?.closest<HTMLElement>(".ak-shell") ?? null;
function bounds(s: HTMLElement) {
  const r = s.getBoundingClientRect();
  const sidebar = s.querySelector(".ak-sidebar")?.getBoundingClientRect().width ?? 0;
  return { right: r.right, max: Math.max(READING_MIN, r.width - sidebar - LIST_MIN) };
}
const current = (s: HTMLElement) =>
  s.querySelector(".ak-reading")?.getBoundingClientRect().width ?? READING_MIN;

export function PaneResizer() {
  const ref = useRef<HTMLDivElement>(null);
  // Only the first render's value: afterwards aria-valuenow is written with the width (React never changes it back).
  const [initial] = useState(() => Math.round(stored() ?? READING_MIN));
  const drag = useRef<{ right: number; max: number; px: number } | null>(null);

  const shell = () => shellOf(ref.current);
  const setValue = (px: number) => ref.current?.setAttribute("aria-valuenow", String(Math.round(px)));

  useLayoutEffect(() => {
    const s = shellOf(ref.current);
    if (!s) return;
    const px = stored();
    if (px !== null) apply(s, px);
    ref.current?.setAttribute("aria-valuenow", String(Math.round(current(s))));
  }, []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const s = shell();
    if (!s || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { ...bounds(s), px: current(s) };
    s.dataset.resizing = "";
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const s = shell();
    if (!d || !s) return;
    d.px = Math.min(d.max, Math.max(READING_MIN, d.right - e.clientX));
    apply(s, d.px);
    setValue(d.px);
  };
  const end = () => {
    const d = drag.current;
    const s = shell();
    drag.current = null;
    if (s) delete s.dataset.resizing;
    if (d) save(d.px);
  };
  const reset = () => {
    const s = shell();
    if (!s) return;
    apply(s, null);
    save(null);
    setValue(current(s));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const s = shell();
    if (!s) return;
    const { max } = bounds(s);
    const now = current(s);
    let px: number | null;
    if (e.key === "ArrowLeft") px = now + STEP;
    else if (e.key === "ArrowRight") px = now - STEP;
    else if (e.key === "Home") px = max;
    else if (e.key === "End") px = READING_MIN;
    else if (e.key === "Enter") px = null;
    else return;
    e.preventDefault();
    e.stopPropagation();
    if (px === null) return reset();
    px = Math.min(max, Math.max(READING_MIN, px));
    apply(s, px);
    save(px);
    setValue(px);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable, valued separator (ARIA window splitter); <hr> cannot take focus or values
    <div
      ref={ref}
      className="ak-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize reading pane"
      aria-controls="ak-reading"
      aria-valuemin={READING_MIN}
      aria-valuenow={initial}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    >
      <span className="ak-resizer__grip" aria-hidden="true" />
    </div>
  );
}
