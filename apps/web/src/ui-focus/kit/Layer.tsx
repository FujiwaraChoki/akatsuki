// Everything that floats: popovers, menus and dialogs share one layer. It holds the keyboard, keeps Tab inside, closes
// on Escape or a press outside, and gives the focus back to where it was. On a phone all of them are bottom sheets
// (kit.css). A layer that closes stays for one short fade.
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon.tsx";
import { holdKeys, Key } from "./keys.tsx";

export type Anchor = Element | { x: number; y: number } | null;

export interface LayerProps {
  open: boolean;
  onClose: () => void;
  label: string;
  /** Hangs from this element. Without one, and without `modal`, it opens a third down the window. */
  anchor?: Anchor;
  /** Which edge of the anchor it lines up with. */
  align?: "start" | "end";
  modal?: boolean;
  wide?: boolean;
  role?: "dialog" | "menu";
  className?: string;
  children: ReactNode;
}

const FOCUSABLE =
  'a[href],button:not([disabled]):not([tabindex="-1"]),input:not([disabled]),textarea:not([disabled]),[tabindex="0"]';
const GAP = 8;
const EDGE = 16;

export function Layer(props: LayerProps) {
  const [shown, setShown] = useState(props.open);
  if (props.open && !shown) setShown(true);
  // Opened again while it still fades, it starts anew instead of showing what was typed before.
  const [opened, setOpened] = useState({ open: props.open, times: 0 });
  if (opened.open !== props.open) setOpened({ open: props.open, times: opened.times + (props.open ? 1 : 0) });
  useEffect(() => {
    if (props.open || !shown) return;
    const t = setTimeout(() => setShown(false), 110);
    return () => clearTimeout(t);
  }, [props.open, shown]);
  // What was in it stays readable while it fades, although its owner already forgot it.
  const last = useRef(props);
  if (props.open) last.current = props;
  if (!shown) return null;
  return createPortal(
    <LayerBody key={opened.times} {...last.current} open={props.open} onClose={props.onClose} />,
    document.body,
  );
}

function LayerBody({
  open,
  onClose,
  label,
  anchor,
  align,
  modal,
  wide,
  role,
  className,
  children,
}: LayerProps) {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const before = useRef<Element | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    before.current = document.activeElement;
    const release = holdKeys();
    const el = panel.current!;
    (
      el.querySelector<HTMLElement>("[data-autofocus]") ??
      el.querySelector<HTMLElement>(FOCUSABLE) ??
      el
    ).focus({
      preventScroll: true,
    });
    return () => {
      release();
      // Unless the action that closed it already moved the focus somewhere.
      if (!el.contains(document.activeElement) && document.activeElement !== document.body) return;
      (document.activeElement as HTMLElement | null)?.blur();
      (before.current as HTMLElement | null)?.focus?.({ preventScroll: true });
    };
  }, [open]);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || modal) return;
    const place = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const { clientWidth: vw, clientHeight: vh } = document.documentElement;
      const r =
        anchor instanceof Element
          ? anchor.getBoundingClientRect()
          : anchor
            ? { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y }
            : { left: (vw - w) / 2, right: (vw + w) / 2, top: vh / 4, bottom: vh / 4 };
      const above = r.bottom + GAP + h > vh - EDGE && r.top - GAP - h > EDGE;
      const top = above ? r.top - GAP - h : Math.min(r.bottom + GAP, Math.max(EDGE, vh - EDGE - h));
      const left = Math.min(
        Math.max(EDGE, align === "end" ? r.right - w : r.left),
        Math.max(EDGE, vw - EDGE - w),
      );
      el.style.top = `${top}px`;
      el.style.left = `${left}px`;
      el.style.setProperty(
        "--fo-origin",
        `${above ? "bottom" : "top"} ${align === "end" ? "right" : "left"}`,
      );
    };
    place();
    window.addEventListener("resize", place);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(el);
    return () => {
      window.removeEventListener("resize", place);
      ro?.disconnect();
    };
  }, [anchor, align, modal]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") {
      const all = [...panel.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = all[0];
      const final = all.at(-1);
      if (!first || !final) return e.preventDefault();
      if (e.shiftKey ? document.activeElement === first : document.activeElement === final) {
        e.preventDefault();
        (e.shiftKey ? final : first).focus();
      }
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the press outside is a shortcut for Escape
    <div
      ref={root}
      className="fo-layer"
      data-modal={modal || undefined}
      data-closing={!open || undefined}
      onPointerDown={(e) => {
        if (e.target !== root.current) return;
        e.preventDefault();
        onClose();
      }}
      onKeyDown={onKeyDown}
    >
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is a dialog, a menu or a listbox */}
      <div
        ref={panel}
        className={`fo-pop ${className ?? ""}`}
        data-wide={wide || undefined}
        role={role ?? "dialog"}
        aria-modal={role === "menu" ? undefined : true}
        aria-label={label}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  );
}

// ───────────── menus ─────────────

export type MenuEntry =
  | {
      label: string;
      onSelect: () => void;
      shortcut?: string;
      /** Grey text at the end, where a key would be. */
      hint?: string;
      checked?: boolean;
      disabled?: boolean;
    }
  | "rule"
  | { title: string };

/** Moves the focus through the items of a list: arrows, Home, End, and the first letters of a label. */
export function moveFocus(e: ReactKeyboardEvent, items: readonly HTMLElement[]): void {
  const i = items.indexOf(document.activeElement as HTMLElement);
  const to =
    e.key === "ArrowDown"
      ? (i + 1) % items.length
      : e.key === "ArrowUp"
        ? (i <= 0 ? items.length : i) - 1
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : -1;
  if (to < 0) return;
  e.preventDefault();
  items[to]?.focus();
}

export function MenuList({ entries, onClose }: { entries: readonly MenuEntry[]; onClose: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  // A choice opens on what holds now; a menu of actions on its first.
  const first = entries.find((e) => typeof e === "object" && "label" in e);
  const chosen =
    first && "checked" in first && first.checked !== undefined
      ? entries.find((e) => typeof e === "object" && "checked" in e && e.checked)
      : undefined;
  const items = () => [...list.current!.querySelectorAll<HTMLElement>(".fo-menu__item")];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the menu role is on the layer
    <div
      ref={list}
      onKeyDown={(e) => {
        moveFocus(e, items());
        if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
        const all = items();
        const from = all.indexOf(document.activeElement as HTMLElement) + 1;
        [...all.slice(from), ...all.slice(0, from)]
          .find((el) => el.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()))
          ?.focus();
      }}
    >
      {entries.map((entry, i) =>
        entry === "rule" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: rules have no identity
          <hr key={i} className="fo-menu__rule" />
        ) : "title" in entry ? (
          <div key={entry.title} className="fo-menu__title">
            {entry.title}
          </div>
        ) : (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a checked entry has the role of a checkbox
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: two accounts can have a label of the same name
            key={`${i}:${entry.label}`}
            type="button"
            role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={entry.checked}
            aria-disabled={entry.disabled || undefined}
            data-autofocus={entry === chosen || undefined}
            className="fo-menu__item"
            onPointerMove={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              if (entry.disabled) return;
              onClose();
              entry.onSelect();
            }}
          >
            <span className="fo-menu__label">{entry.label}</span>
            {entry.checked && (
              <span className="fo-menu__tick">
                <Icon name="check" width={16} height={16} />
              </span>
            )}
            {entry.hint && <span className="fo-menu__hint">{entry.hint}</span>}
            {entry.shortcut && <Key id={entry.shortcut} />}
          </button>
        ),
      )}
    </div>
  );
}

export interface MenuProps {
  label: string;
  entries: readonly MenuEntry[] | (() => readonly MenuEntry[]);
  align?: "start" | "end";
  /** Renders the trigger; spread the props on a button. */
  trigger: (props: {
    onClick: (e: { currentTarget: Element }) => void;
    "aria-haspopup": "menu";
    "aria-expanded": boolean;
  }) => ReactNode;
}

export function Menu({ label, entries, align, trigger }: MenuProps) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const close = () => setAnchor(null);
  return (
    <>
      {trigger({
        onClick: (e) => setAnchor(e.currentTarget),
        "aria-haspopup": "menu",
        "aria-expanded": anchor !== null,
      })}
      <Layer
        open={anchor !== null}
        onClose={close}
        label={label}
        anchor={anchor}
        align={align}
        role="menu"
        className="fo-menu"
      >
        {anchor && <MenuList entries={typeof entries === "function" ? entries() : entries} onClose={close} />}
      </Layer>
    </>
  );
}

export function Dialog({
  title,
  children,
  actions,
  ...rest
}: Omit<LayerProps, "label" | "modal" | "anchor" | "align" | "role"> & {
  title: string;
  actions?: ReactNode;
}) {
  return (
    <Layer modal label={title} {...rest}>
      <h2 className="fo-title">{title}</h2>
      {children}
      {actions && <div className="fo-dialog__actions">{actions}</div>}
    </Layer>
  );
}
