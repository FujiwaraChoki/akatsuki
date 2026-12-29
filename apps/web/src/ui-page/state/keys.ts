// The keyboard. Two rules, because on this page talking comes first:
//  - nothing chosen: whatever is typed goes to the command line;
//  - a sentence or an open conversation chosen with the keyboard: single keys act on it (packages/shortcuts).
// A letter that is followed at once by another one was the start of a word, not a command: "shorter" does not star
// and put off the conversation it is meant to change. So a letter waits a moment before it acts, and words go to the
// command line from anywhere.
// The arrow keys, Enter or Tab choose; the pointer gives the keyboard back to the line. Combinations with Ctrl or
// Cmd work everywhere. Screens add their handlers with `useKeys`; the innermost one wins.
import { createMatcher, type Keymap, type Platform, type Scope } from "@akatsuki/shortcuts";
import { useEffect, useRef } from "react";
import { isTextInput } from "../../keyboard/useShortcuts.ts";
import { line } from "./line.ts";

export type Handlers = Partial<Record<string, () => void>>;
type When = (() => boolean) | undefined;
const layers = new Set<{ level: number; handlers: { current: Handlers }; when: { current: When } }>();

/**
 * Handlers while the component is mounted, and while `when` holds. A higher `level` is nearer to what the person is
 * looking at.
 */
export function useKeys(handlers: Handlers, level: number, when?: () => boolean): void {
  const latest = useRef(handlers);
  latest.current = handlers;
  const only = useRef(when);
  only.current = when;
  useEffect(() => {
    const layer = { level, handlers: latest, when: only };
    layers.add(layer);
    return () => {
      layers.delete(layer);
    };
  }, [level]);
}

const find = (id: string): (() => void) | undefined =>
  [...layers]
    .sort((a, b) => b.level - a.level)
    .find((l) => l.handlers.current[id] && (l.when.current?.() ?? true))?.handlers.current[id];

let byKeys = false;
/** Whether the person is moving with the keyboard, on something that keys can act on. */
export const choosing = (): boolean => byKeys && !!document.activeElement?.closest("[data-pa-nav]");
/** Focus was moved for a key press: what follows acts on it. */
export const chooseByKeys = (): void => {
  byKeys = true;
};

const WITH_KEYS: readonly Scope[] = ["global", "mail", "list", "thread"];
/** Ctrl+Enter sends from anywhere. Not for single keys: "compose" is a place to type, which turns the global ones off. */
const WITH_CTRL: readonly Scope[] = [...WITH_KEYS, "compose"];
const WHILE_TYPING: readonly Scope[] = ["global", "mail", "thread", "compose", "search"];

/** How long a letter waits for the next one, in ms. Longer than the gap inside a typed word. */
const WORD_MS = 240;
const LETTER = /^\p{L}$/u;
/** They move, and are pressed in quick runs, so they do not wait. No instruction begins with X. */
const AT_ONCE = /^[jkx]$/i;

/** One listener for the whole page. */
export function useKeyboard({ platform, keymap }: { platform: Platform; keymap: Keymap }): void {
  useEffect(() => {
    const matcher = createMatcher({ platform, keymap });
    /** The letters typed so far, and what they stand for unless a word comes of them. */
    let held: { letters: string; run: (() => void) | null; timer: ReturnType<typeof setTimeout> } | null =
      null;
    const hold = (letters: string, run: (() => void) | null) => {
      held = { letters, run, timer: setTimeout(settle, WORD_MS) };
    };
    const drop = (): string => {
      if (!held) return "";
      clearTimeout(held.timer);
      const { letters } = held;
      held = null;
      return letters;
    };
    /** It was a command after all. */
    const settle = () => {
      const run = held?.run;
      drop();
      run?.();
    };
    const onPointer = () => {
      settle();
      byKeys = false;
      matcher.reset();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return;
      const el = document.activeElement;
      const typing = isTextInput(el);
      if (document.querySelector(".pa-layer")) return;
      if (e.key === "Tab" || (e.key.startsWith("Arrow") && !typing)) byKeys = true;
      const combined = e.ctrlKey || e.metaKey || e.altKey;
      const plain = e.key.length === 1 && !combined;
      const letter = plain && LETTER.test(e.key);
      if (held && !typing && e.key !== "Shift") {
        const again = held.letters.endsWith(e.key);
        if (letter && !again && !AT_ONCE.test(e.key)) {
          // A chord ("g" then "i") may be one, or the second letter of a word: the third decides.
          const r = held.run ? null : matcher.handle(e, new Set(WITH_KEYS));
          const run = r?.kind === "match" ? find(r.id) : undefined;
          const letters = drop() + e.key;
          e.preventDefault();
          if (run) return hold(letters, run);
          matcher.reset();
          return line.want("talk", letters);
        }
        settle();
      }
      // An empty command line has nothing of its own to take back.
      const writing = typing && !(el?.matches(".pa-line__input") && (el as HTMLInputElement).value === "");
      if (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !writing) {
        e.preventDefault();
        return find("undo")?.();
      }
      // Enter and Space press what has the focus.
      if (
        (e.key === "Enter" || e.key === " ") &&
        !combined &&
        el?.closest("button, a[href], input, textarea, [role='button']")
      )
        return;
      if (e.key === "Tab") return;
      if (plain && !typing && !choosing()) {
        if (e.key === " ") return; // scrolls, as everywhere
        // The line has the focus before the browser puts the character in.
        if (e.key === "/") e.preventDefault();
        if (e.key === "?") {
          e.preventDefault();
          return find("help.shortcuts")?.();
        }
        line.want("talk");
        return;
      }
      if (typing && !combined && e.key !== "Escape") return;
      const r = matcher.handle(e, new Set(typing ? WHILE_TYPING : combined ? WITH_CTRL : WITH_KEYS));
      if (r.kind === "pending") {
        e.preventDefault();
        if (letter && !typing) hold(e.key, null);
        return;
      }
      // A letter that means nothing here begins a word.
      const word = letter && !typing && !e.repeat;
      if (r.kind === "none" && word) line.want("talk");
      if (r.kind !== "match") return;
      const id = r.id === "compose.close" || r.id === "search.close" ? "nav.back" : r.id;
      const run = find(id);
      if (!run && word) return line.want("talk");
      if (!run || (id === "compose.send" && e.repeat)) return;
      e.preventDefault();
      if (e.repeat && letter && !typing && !AT_ONCE.test(e.key)) return;
      if (letter && !typing && !AT_ONCE.test(e.key)) return hold(e.key, () => find(id)?.());
      run();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      drop();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [platform, keymap]);
}
