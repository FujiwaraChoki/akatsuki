// The keyboard. One listener for the whole app; screens register what they answer to with `useKeys`, the newest
// registration wins, and an open layer (menu, picker, dialog) owns the keyboard until it closes. Bindings come from
// packages/shortcuts (`thread.archive`, `compose.send`); `key:<KeyboardEvent.key>` is for the few keys that belong to
// Focus alone: 1 2 3 for the stances and the left and right arrows for the people.
import {
  comboEquals,
  comboFromEvent,
  createMatcher,
  formatKeys,
  hasCommandModifier,
  keysFor,
  parseSequence,
  type Scope,
  SHORTCUTS,
} from "@akatsuki/shortcuts";
import { firstKeys, useAriaKeyShortcuts, useUiConfig } from "@akatsuki/ui";
import { useEffect, useMemo, useRef } from "react";

export type KeyHandlers = Record<string, (() => void) | undefined | null | false>;

interface Registration {
  current: KeyHandlers;
}
const registrations: Registration[] = [];

/** Whoever uses a shortcut works with the keyboard: from then on, on this device, the words show their keys. */
const SHOWN = "ak:show-keys";
function showKeys(): void {
  if (document.documentElement.dataset.keys) return;
  document.documentElement.dataset.keys = "true";
  try {
    localStorage.setItem(SHOWN, "1");
  } catch {
    /* private window: until the tab closes */
  }
}
function keysWereShown(): boolean {
  try {
    return localStorage.getItem(SHOWN) === "1";
  } catch {
    return false;
  }
}
let layers = 0;

/** Called by an open layer; returns its release. */
export function holdKeys(): () => void {
  layers++;
  let held = true;
  return () => {
    if (held) layers--;
    held = false;
  };
}

export function useKeys(handlers: KeyHandlers, enabled = true): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    if (!enabled) return;
    registrations.push(ref);
    return () => {
      registrations.splice(registrations.indexOf(ref), 1);
    };
  }, [enabled]);
}

function handlerFor(id: string): (() => void) | null {
  for (let i = registrations.length - 1; i >= 0; i--) {
    const run = registrations[i]!.current[id];
    if (run) return run;
  }
  return null;
}

/** Shortcut ids that something on screen answers to right now (the help dialog lists these). */
export function activeKeys(): Set<string> {
  return new Set(registrations.flatMap((r) => Object.keys(r.current).filter((id) => r.current[id])));
}

export function inText(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !/^(checkbox|radio|button|submit|file)$/.test(el.type);
  return (el as HTMLElement | null)?.isContentEditable === true || el?.getAttribute("role") === "textbox";
}

const STAGE: ReadonlySet<Scope> = new Set(["global", "thread", "list"]);
const TEXT: ReadonlySet<Scope> = new Set(["global", "compose"]);
const COMPOSE = SHORTCUTS.filter((s) => s.scope === "compose");

export function KeyListener() {
  const { platform, keymap } = useUiConfig();
  const matcher = useMemo(() => createMatcher({ platform, keymap }), [platform, keymap]);
  useEffect(() => {
    if (keysWereShown()) showKeys();
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || layers > 0) return;
      const text = inText(document.activeElement);
      const fire = (id: string) => {
        const run = handlerFor(id);
        if (!run) return false;
        e.preventDefault();
        e.stopPropagation();
        // A held key must not send or archive one person after another.
        if (!e.repeat) run();
        showKeys();
        return true;
      };
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!text && plain && !e.shiftKey && fire(`key:${e.key}`)) return;
      // Up and down scroll the page. Tab, Enter and Space belong to the focused control.
      if (/^(ArrowUp|ArrowDown|Tab)$/.test(e.key)) return;
      if (plain && (e.key === "Enter" || e.key === " ")) return;
      const hit = matcher.handle(e, text ? TEXT : STAGE);
      if (hit.kind === "pending") return e.preventDefault();
      if (hit.kind === "match") return void fire(hit.id);
      // Send, attach and the like also work while the focus is not in the text.
      const combo = comboFromEvent(e);
      if (text || !hasCommandModifier(combo)) return;
      for (const s of COMPOSE)
        for (const k of keysFor(s, platform, keymap))
          if (comboEquals(parseSequence(k)[0]!, combo) && fire(s.id)) return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [matcher, platform, keymap]);
  return null;
}

/** "Ctrl ↵", "⌘↵", "⇧H": short enough to stand beside a word. */
export function useKeyLabel(id: string | undefined): string | null {
  const config = useUiConfig();
  if (!id) return null;
  if (id.startsWith("key:")) return id.slice(4).replace("ArrowRight", "→").replace("ArrowLeft", "←");
  const keys = firstKeys(id, config);
  if (!keys) return null;
  return formatKeys(keys, config.platform)
    .replace("Enter", "↵")
    .replace("Shift+", "⇧")
    .replace(/\+(?=.)/g, " ");
}

/** The key that does what the word beside it does. Screen readers get `aria-keyshortcuts` instead. */
export function Key({ id }: { id: string }) {
  const label = useKeyLabel(id);
  return label ? (
    <span className="fo-key" aria-hidden="true">
      {label}
    </span>
  ) : null;
}

export function useAriaKeys(id: string | undefined): string | undefined {
  const known = useAriaKeyShortcuts(id?.startsWith("key:") ? undefined : id);
  return id?.startsWith("key:") ? id.slice(4) : known;
}
