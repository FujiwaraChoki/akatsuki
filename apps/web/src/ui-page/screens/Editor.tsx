// The words of a message, written by Akatsuki or by hand, in one place that is always editable. A plain textarea
// does the typing (selection, spelling, IME and undo are the browser's); the same text is laid out behind it to give
// the height, to draw the blanks that still have to be filled in, and to let new words come in while they stream.
import { findBlanks, nextBlank, splitBlanks } from "@akatsuki/pilot";
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type Ref,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { cx } from "../kit/cx.ts";

export interface EditorHandle {
  focus(at?: "start" | "end"): void;
  /** Selects a blank, so that the next key fills it in. False when there is none. */
  toBlank(): boolean;
  insert(text: string): void;
}

export function Editor({
  text,
  writing,
  waiting,
  label,
  placeholder,
  onEdit,
  onFiles,
  onFocus,
  onSnippet,
  ref,
}: {
  text: string;
  /** Words are arriving. The text can still be clicked into and typed over. */
  writing: boolean;
  /** The text it starts from while a change is on its way: shown pale until the first new word. */
  waiting?: string | null;
  label: string;
  placeholder: string;
  onEdit: (text: string) => void;
  onFiles?: (files: File[]) => void;
  onFocus?: () => void;
  /** The words behind ";shortcut", or null when there is no such snippet. */
  onSnippet?: (shortcut: string) => string | null;
  ref?: Ref<EditorHandle>;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [over, setOver] = useState(false);

  const select = (from: number) => {
    const el = area.current;
    const blank = el && nextBlank(el.value, from);
    if (!el || !blank) return false;
    el.focus({ preventScroll: true });
    el.setSelectionRange(blank.start, blank.end);
    return true;
  };
  useImperativeHandle(ref, () => ({
    focus(at = "end") {
      const el = area.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      const n = at === "end" ? el.value.length : 0;
      el.setSelectionRange(n, n);
    },
    toBlank: () => select(0),
    insert(more) {
      const el = area.current;
      if (!el) return;
      const { selectionStart: a, selectionEnd: b, value } = el;
      const space = a > 0 && !/\s$/.test(value.slice(0, a)) && !/^\s/.test(more) ? " " : "";
      const next = value.slice(0, a) + space + more + value.slice(b);
      onEdit(next);
      const caret = a + space.length + more.length;
      requestAnimationFrame(() => {
        el.focus({ preventScroll: true });
        el.setSelectionRange(caret, caret);
      });
    },
  }));

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    // Tab goes from blank to blank; after the last one it leaves, as everywhere.
    if (e.key === "Tab" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const caret = el.selectionStart;
      const typed = /(?:^|\s);([a-z0-9_-]{1,32})$/i.exec(el.value.slice(0, caret));
      const words = typed && caret === el.selectionEnd ? onSnippet?.(typed[1]!) : null;
      if (typed && words) {
        e.preventDefault();
        const from = caret - typed[1]!.length - 1;
        onEdit(el.value.slice(0, from) + words + el.value.slice(caret));
        requestAnimationFrame(() => {
          el.setSelectionRange(from + words.length, from + words.length);
          select(from);
        });
        return;
      }
      const next = findBlanks(el.value).find((b) => b.start >= el.selectionEnd);
      if (next) {
        e.preventDefault();
        el.setSelectionRange(next.start, next.end);
      }
    }
  };
  /** A click into a blank takes all of it: one never edits the brackets. */
  const onClick = () => {
    const el = area.current;
    if (!el || el.selectionStart !== el.selectionEnd) return;
    const at = el.selectionStart;
    const blank = findBlanks(el.value).find((b) => at > b.start && at < b.end);
    if (blank) el.setSelectionRange(blank.start, blank.end);
  };
  const paste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (files.length === 0 || !onFiles) return;
    e.preventDefault();
    onFiles(files);
  };
  const drop = (e: DragEvent) => {
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length === 0 || !onFiles) return;
    e.preventDefault();
    onFiles(files);
  };

  // While words are replaced the place keeps its height, so nothing below it moves up and down again.
  const box = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  const was = useRef(writing);
  if (writing && !was.current) height.current = box.current?.offsetHeight ?? 0;
  if (!writing) height.current = 0;
  was.current = writing;

  const pale = writing && text === "" && !!waiting;
  const shown = pale ? waiting : text;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is an extra way to attach one
    <div
      ref={box}
      style={height.current ? { minHeight: height.current } : undefined}
      className={cx(
        "pa-editor",
        writing && "pa-editor--writing",
        pale && "pa-editor--pale",
        over && "pa-editor--over",
      )}
      onDragOver={(e) => {
        if (!onFiles || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="pa-editor__words" aria-hidden="true">
        {writing
          ? shown.split(/(?<=\s)/).map((w, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: words only ever follow the ones before them
              <span key={i} className={pale ? undefined : "pa-editor__word"}>
                {w}
              </span>
            ))
          : splitBlanks(shown).map((p, i) =>
              // biome-ignore lint/suspicious/noArrayIndexKey: parts of one text, in order
              p.blank ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>,
            )}
        {/* A trailing newline needs something on it to have a height. */}
        {"\u200b"}
      </div>
      <textarea
        ref={area}
        className="pa-editor__area"
        aria-label={label}
        aria-busy={writing || undefined}
        placeholder={shown ? undefined : placeholder}
        value={text}
        onChange={(e) => onEdit(e.target.value)}
        onKeyDown={onKeyDown}
        onClick={onClick}
        onPaste={paste}
        onFocus={onFocus}
        spellCheck
        rows={1}
      />
    </div>
  );
}
