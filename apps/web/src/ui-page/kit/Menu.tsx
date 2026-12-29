// A small sheet of words beside the word that opened it. Arrow keys, Home, End and typing move; Escape and Tab
// close and give the focus back. On a phone it rises from the bottom.
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { usePhone } from "./motion.ts";

const items = (root: HTMLElement | null) => [
  ...(root?.querySelectorAll<HTMLElement>(".pa-menu__item:not(:disabled)") ?? []),
];

export function Menu({
  anchor,
  label,
  onClose,
  children,
  role = "menu",
}: {
  anchor: HTMLElement | null;
  label: string;
  /** `restore` is false when something else takes the focus. */
  onClose: () => void;
  children: ReactNode;
  role?: "menu" | "dialog";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  const [at, setAt] = useState<{ left: number; top: number; origin: string } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor || phone) return;
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const below = a.bottom + 6 + h <= window.innerHeight - 16 || a.top < h + 22;
      const top = below ? Math.min(a.bottom + 6, window.innerHeight - h - 16) : a.top - h - 6;
      const left = Math.max(16, Math.min(a.left - 10, window.innerWidth - w - 16));
      setAt({ left, top: Math.max(16, top), origin: below ? "top left" : "bottom left" });
    };
    place();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(el);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, phone]);

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>("[data-autofocus]") ?? items(el)[0] ?? el;
    first?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (el && !el.contains(e.target as Node) && !anchor?.contains(e.target as Node)) close.current();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      // Only when the focus would be lost: the chosen action may have moved it.
      if (el?.contains(document.activeElement) || document.activeElement === document.body)
        anchor?.focus({ preventScroll: true });
    };
  }, [anchor]);

  const typed = useRef({ text: "", at: 0 });
  const onKeyDown = (e: KeyboardEvent) => {
    const list = items(ref.current);
    const i = list.indexOf(document.activeElement as HTMLElement);
    const inField = e.target instanceof HTMLInputElement;
    const go = (n: number) => {
      e.preventDefault();
      list[(n + list.length) % list.length]?.focus();
    };
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close.current();
    } else if (e.key === "Tab" && role === "menu") {
      e.preventDefault();
      close.current();
    } else if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
    else if (e.key === "Home" && !inField) go(0);
    else if (e.key === "End" && !inField) go(-1);
    else if (!inField && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      typed.current = {
        text: (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase(),
        at: now,
      };
      const hit = list.find((x) => x.textContent?.trim().toLowerCase().startsWith(typed.current.text));
      if (hit) {
        e.preventDefault();
        hit.focus();
      }
    }
    e.stopPropagation();
  };

  const body = (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useAriaPropsSupportedByRole: `role` is menu or dialog
    <div
      ref={ref}
      className={phone ? "pa-sheet pa-sheet--menu" : "pa-menu"}
      role={role}
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={
        phone
          ? undefined
          : at
            ? { left: at.left, top: at.top, ["--pa-origin" as string]: at.origin }
            : // Not `visibility`: something hidden that way cannot take the focus.
              { opacity: 0, left: 0, top: 0 }
      }
    >
      {children}
    </div>
  );
  return createPortal(
    <div className="pa pa-layer">{phone ? <div className="pa-scrim">{body}</div> : body}</div>,
    document.body,
  );
}

export function Item({
  children,
  hint,
  onSelect,
  disabled,
  autoFocus,
  checked,
}: {
  children: ReactNode;
  /** One of several: whether it is the one that is chosen. */
  checked?: boolean;
  hint?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: only a radio item has `checked`
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      className="pa-menu__item"
      disabled={disabled}
      data-autofocus={autoFocus || undefined}
      onClick={onSelect}
    >
      <span>{children}</span>
      {hint && <span className="pa-menu__hint">{hint}</span>}
    </button>
  );
}

/** Open and close for one menu, with the word it belongs to. */
export function useMenu<T extends HTMLElement = HTMLButtonElement>(): {
  open: boolean;
  anchor: RefObject<T | null>;
  toggle: () => void;
  show: () => void;
  close: () => void;
} {
  const [open, setOpen] = useState(false);
  const anchor = useRef<T | null>(null);
  return {
    open,
    anchor,
    toggle: useCallback(() => setOpen((o) => !o), []),
    show: useCallback(() => setOpen(true), []),
    close: useCallback(() => setOpen(false), []),
  };
}
