// The text on the paper: a ProseMirror editor over the composer's schema (compose/editorMarkdown.ts), so a letter is
// Markdown everywhere. It differs from the composer's editor in three ways: text that Akatsuki writes arrives as small
// changes that settle in, fill-ins such as [time] are slots to press or to reach with Tab, and a text that is swapped
// for another one crossfades.
import { findBlanks } from "@akatsuki/pilot";
import { EditorState, Plugin, PluginKey, Selection, TextSelection } from "prosemirror-state";
import { Decoration, type DecorationSet, EditorView } from "prosemirror-view";
import { type Ref, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { markdownSlice, parseMarkdown, serializeMarkdown } from "../../compose/editorMarkdown.ts";
import { bareLinks, formattedSlice, insertText, plugins } from "../../compose/MessageEditor.tsx";
import { calm } from "../stage/motion.ts";

export interface EditorHandle {
  view: EditorView | null;
  focus: (at?: "start" | "end") => void;
  insert: (text: string) => void;
  /** Selects the first fill-in, or the next one after the caret. False when there is none. */
  toBlank: () => boolean;
}

export interface EditorProps {
  ref?: Ref<EditorHandle>;
  text: string;
  /** Characters at the end of `text` that are about to be replaced. */
  old?: number;
  /** Akatsuki is writing: changes settle in word by word. Otherwise another text crossfades. */
  streaming: boolean;
  /** Not while an instruction is being carried out. */
  readOnly: boolean;
  /** Brackets are fill-ins only in a text Akatsuki wrote. */
  blanks: boolean;
  label: string;
  placeholder: string;
  describedBy?: string;
  onChange: (markdown: string) => void;
  onFiles: (files: File[]) => void;
  onEscape: () => void;
  onFocus?: (focused: boolean) => void;
  onSelection?: () => void;
}

interface Extra {
  blanks: boolean;
  old: number;
  /** Ranges that just arrived. */
  fresh: { from: number; to: number; until: number }[];
}
const extraKey = new PluginKey<Extra>("fo-extra");
const SETTLE_MS = 320;

const extra = new Plugin<Extra>({
  key: extraKey,
  state: {
    init: () => ({ blanks: true, old: 0, fresh: [] }),
    apply(tr, value) {
      const patch = tr.getMeta(extraKey) as
        | (Partial<Extra> & { add?: { from: number; to: number } })
        | undefined;
      if (!tr.docChanged && !patch) return value;
      const now = Date.now();
      const fresh = value.fresh
        .filter((f) => f.until > now)
        .map((f) => ({ ...f, from: tr.mapping.map(f.from, 1), to: tr.mapping.map(f.to, -1) }));
      if (patch?.add) fresh.push({ ...patch.add, until: now + SETTLE_MS });
      return { ...value, ...patch, fresh };
    },
  },
});

/** The document position `chars` characters of text before its end. */
function fromEnd(doc: EditorState["doc"], chars: number): number {
  let left = chars;
  let at = doc.content.size;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    // Blocks come in order: remember where each starts, then walk back.
    blocks.push({ pos: pos + 1, size: node.content.size });
    return false;
  });
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i]!;
    if (left <= b.size) {
      at = b.pos + b.size - left;
      break;
    }
    at = b.pos;
    // The blank line between two paragraphs.
    left -= b.size + 2;
  }
  blocks.length = 0;
  return at;
}
const blocks: { pos: number; size: number }[] = [];

export function blankRanges(doc: EditorState["doc"]): { from: number; to: number; label: string }[] {
  const out: { from: number; to: number; label: string }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    if (!node.type.spec.code)
      for (const b of findBlanks(node.textBetween(0, node.content.size, undefined, "\n")))
        out.push({ from: pos + 1 + b.start, to: pos + 1 + b.end, label: b.label });
    return false;
  });
  return out;
}

function decorations(state: EditorState, placeholder: string): DecorationSet {
  const { doc, selection } = state;
  const { blanks, old, fresh } = extraKey.getState(state)!;
  const out: Decoration[] = [];
  if (blanks)
    for (const b of blankRanges(doc)) {
      out.push(
        Decoration.inline(b.from, b.to, {
          class: selection.from === b.from && selection.to === b.to ? "fo-blank fo-blank--on" : "fo-blank",
        }),
        Decoration.inline(b.from, b.from + 1, { class: "fo-blank__edge" }),
        Decoration.inline(b.to - 1, b.to, { class: "fo-blank__edge" }),
      );
    }
  if (old > 0) {
    const from = fromEnd(doc, old);
    if (from < doc.content.size) out.push(Decoration.inline(from, doc.content.size, { class: "fo-old" }));
  }
  for (const f of fresh)
    if (f.to > f.from) out.push(Decoration.inline(f.from, f.to, { class: "fo-fresh" }, { fresh: f.until }));
  const only = doc.childCount === 1 ? doc.firstChild : null;
  if (only?.isTextblock && only.content.size === 0)
    out.push(Decoration.node(0, only.nodeSize, { class: "fo-empty", "data-placeholder": placeholder }));
  return bareLinks(state).add(doc, out);
}

function stateFor(text: string, blanks: boolean): EditorState {
  const doc = parseMarkdown(text);
  const state = EditorState.create({ doc, plugins: [extra, ...plugins], selection: Selection.atStart(doc) });
  return state.apply(state.tr.setMeta(extraKey, { blanks }));
}

export function Editor({ ref, ...props }: EditorProps) {
  const { text, old = 0, streaming, readOnly, blanks, label, placeholder, describedBy } = props;
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  /** The Markdown the document stands for. */
  const current = useRef(text);
  const wasStreaming = useRef(streaming);
  latest.current = props;

  useLayoutEffect(() => {
    const v = new EditorView(
      { mount: host.current! },
      {
        state: stateFor(latest.current.text, latest.current.blanks),
        editable: () => !latest.current.readOnly,
        dispatchTransaction(tr) {
          v.updateState(v.state.apply(tr));
          if (tr.docChanged && !tr.getMeta("fo-outside")) {
            current.current = serializeMarkdown(v.state.doc);
            latest.current.onChange(current.current);
          }
          latest.current.onSelection?.();
        },
        decorations: (state) => decorations(state, latest.current.placeholder),
        clipboardTextParser: markdownSlice,
        handleDOMEvents: {
          keydown: (_, e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              latest.current.onEscape();
              return true;
            }
            return e.key === "Enter" && (e.metaKey || e.ctrlKey);
          },
          paste: (_, e) => {
            const files = [...(e.clipboardData?.files ?? [])];
            if (!files.length) return false;
            e.preventDefault();
            latest.current.onFiles(files);
            return true;
          },
          drop: (_, e) => !!e.dataTransfer?.files.length,
          focus: () => {
            latest.current.onFocus?.(true);
            return false;
          },
          blur: () => {
            latest.current.onFocus?.(false);
            return false;
          },
        },
        handleKeyDown(v, e) {
          return e.key === "Tab" && !e.shiftKey && latest.current.blanks && toBlank(v);
        },
        handleClick(v, pos) {
          if (!latest.current.blanks) return false;
          const hit = blankRanges(v.state.doc).find((b) => pos >= b.from && pos <= b.to);
          if (!hit) return false;
          select(v, hit.from, hit.to);
          return true;
        },
        handleTextInput(v, from, to, typed) {
          if (typed.length < 2 || v.composing || v.state.selection.$from.parent.type.spec.code) return false;
          const slice = formattedSlice(typed);
          if (!slice) return false;
          v.dispatch(v.state.tr.replaceRange(from, to, slice).scrollIntoView());
          return true;
        },
      },
    );
    view.current = v;
    current.current = latest.current.text;
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const v = view.current!;
    v.setProps({ editable: () => !readOnly });
    const live = streaming || wasStreaming.current;
    wasStreaming.current = streaming;
    if (current.current !== text) {
      current.current = text;
      if (live) flow(v, text, old, blanks);
      else swap(v, text, blanks, box.current!);
    } else if (extraKey.getState(v.state)!.old !== old || extraKey.getState(v.state)!.blanks !== blanks)
      v.dispatch(v.state.tr.setMeta(extraKey, { old, blanks }));
  }, [text, old, streaming, readOnly, blanks]);

  useImperativeHandle(ref, () => ({
    get view() {
      return view.current;
    },
    focus(at) {
      const v = view.current;
      if (!v) return;
      if (at)
        v.dispatch(
          v.state.tr.setSelection(
            at === "end" ? Selection.atEnd(v.state.doc) : Selection.atStart(v.state.doc),
          ),
        );
      v.focus();
    },
    insert(more) {
      const v = view.current;
      if (!v) return;
      insertText(v, more);
      v.focus();
    },
    toBlank: () => !!view.current && toBlank(view.current),
  }));

  return (
    <div ref={box} className="fo-text-box">
      {/* biome-ignore lint/a11y/useSemanticElements: rich text needs a contenteditable host */}
      <div
        ref={host}
        className="fo-editor"
        role="textbox"
        tabIndex={0}
        aria-label={label}
        aria-multiline="true"
        aria-placeholder={placeholder}
        aria-describedby={describedBy}
        aria-readonly={readOnly}
        aria-busy={streaming || undefined}
      />
    </div>
  );
}

function select(v: EditorView, from: number, to: number) {
  v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, from, to)).scrollIntoView());
}

function toBlank(v: EditorView): boolean {
  const all = blankRanges(v.state.doc);
  const { from, to } = v.state.selection;
  const next = all.find((b) => b.from >= to && b.from !== from) ?? all[0];
  if (!next) return false;
  if (next.from === from && next.to === to && v.hasFocus()) return false;
  v.focus();
  select(v, next.from, next.to);
  return true;
}

/** Changes only what differs, and lets the new words settle. */
function flow(v: EditorView, text: string, old: number, blanks: boolean) {
  const next = parseMarkdown(text);
  const doc = v.state.doc;
  const start = doc.content.findDiffStart(next.content);
  const tr = v.state.tr.setMeta("fo-outside", true).setMeta("addToHistory", false);
  if (start === null) {
    v.dispatch(tr.setMeta(extraKey, { old, blanks }));
    return;
  }
  let { a, b } = doc.content.findDiffEnd(next.content)!;
  const overlap = start - Math.min(a, b);
  if (overlap > 0) {
    a += overlap;
    b += overlap;
  }
  tr.replace(start, a, next.slice(start, b));
  // Of the changed range only the new words settle; what is left of the old text is dimmed.
  const newEnd = old > 0 ? Math.min(b, fromEnd(next, old)) : b;
  tr.setMeta(extraKey, { old, blanks, ...(newEnd > start && { add: { from: start, to: newEnd } }) });
  v.dispatch(tr);
}

/** Another text takes the place of this one: crossfade, and move to its height. */
function swap(v: EditorView, text: string, blanks: boolean, box: HTMLElement) {
  const still = calm() || box.offsetHeight === 0;
  const height = box.offsetHeight;
  const copy = still ? null : (v.dom.cloneNode(true) as HTMLElement);
  const focused = v.hasFocus();
  const state = stateFor(text, blanks);
  v.updateState(focused ? state.apply(state.tr.setSelection(Selection.atEnd(state.doc))) : state);
  if (!copy) return;
  copy.className = "fo-editor fo-editor--leaving";
  copy.removeAttribute("role");
  copy.contentEditable = "false";
  copy.inert = true;
  box.querySelector(".fo-editor--leaving")?.remove();
  box.append(copy);
  const gone = () => copy.remove();
  copy
    .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "linear", fill: "forwards" })
    .finished.then(gone, gone);
  v.dom.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 200,
    delay: 60,
    easing: "linear",
    fill: "backwards",
  });
  if (box.offsetHeight !== height)
    box.animate([{ height: `${height}px` }, { height: `${box.offsetHeight}px` }], {
      duration: 240,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    });
}
