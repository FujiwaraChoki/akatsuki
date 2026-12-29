import { baseKeymap, chainCommands, exitCode, toggleMark } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  undoInputRule,
  wrappingInputRule,
} from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { MarkType } from "prosemirror-model";
import { splitListItem } from "prosemirror-schema-list";
import { type Command, EditorState, Selection, TextSelection, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import "prosemirror-view/style/prosemirror.css";
import { type RefObject, useLayoutEffect, useRef } from "react";
import { markdownSlice, parseMarkdown, schema, serializeMarkdown, validLink } from "./editorMarkdown.ts";

const { nodes, marks } = schema;

// Remove just the delimiters so an inner mark survives a surrounding one.
// Backspace immediately after a conversion restores the typed characters.
function inlineRule(pattern: RegExp, type: MarkType) {
  return new InputRule(
    pattern,
    (state, match, from, to) => {
      const [, opener, content, href] = match;
      if (!opener || !content || (href && !validLink(href))) return null;
      const $from = state.doc.resolve(from);
      if (type !== marks.code && $from.parent.textBetween(0, $from.parentOffset).split("`").length % 2 === 0)
        return null;
      const start = from + opener.length;
      const end = start + content.length;
      if (end > to) return null;
      return state.tr
        .delete(end, to)
        .delete(from, start)
        .addMark(from, from + content.length, type.create(href ? { href } : null))
        .ensureMarks($from.marks());
    },
    { inCodeMark: false },
  );
}

// Bare URLs remain editable as text even while the user changes their destination.
export function bareLinks({ doc }: EditorState) {
  const links: Decoration[] = [];
  doc.descendants((node, pos, parent) => {
    if (
      !node.isText ||
      parent?.type.spec.code ||
      marks.code.isInSet(node.marks) ||
      marks.link.isInSet(node.marks)
    )
      return;
    for (const match of node.text!.matchAll(/(?<![\p{L}\p{N}])https?:\/\/[^\s<>]*[^\s<>.,;:!?'")]/giu)) {
      const start = pos + match.index;
      links.push(Decoration.inline(start, start + match[0].length, { class: "ak-message-url" }));
    }
  });
  return DecorationSet.create(doc, links);
}

// Enter after an opening or closing Markdown fence. Shift-Enter also leaves a code block.
const codeFence: Command = (state, dispatch) => {
  const { $from, empty, from } = state.selection;
  const block = $from.parent;
  if (!empty || $from.parentOffset !== block.content.size) return false;
  if (
    block.type === nodes.paragraph &&
    /^```[\w-]*$/.test(block.textContent) &&
    $from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), nodes.code_block)
  ) {
    dispatch?.(
      state.tr.delete($from.start(), from).setBlockType($from.start(), $from.start(), nodes.code_block),
    );
    return true;
  }
  if (block.type !== nodes.code_block || !/(^|\n)```$/.test(block.textContent)) return false;
  const pos = $from.after();
  const tr = state.tr.insert(pos, nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, pos + 1));
  tr.delete(Math.max($from.start(), from - 4), from);
  dispatch?.(tr.scrollIntoView());
  return true;
};

/** History, Markdown input rules and keys: what every editor over this schema needs. */
export const plugins = [
  history(),
  inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,3}) $/, nodes.heading, (m) => ({ level: m[1]!.length })),
      textblockTypeInputRule(/^``` $/, nodes.code_block),
      wrappingInputRule(/^> $/, nodes.blockquote),
      wrappingInputRule(/^[-+*] $/, nodes.bullet_list),
      wrappingInputRule(/^(\d{1,9})[.)] $/, nodes.ordered_list, (m) => ({ order: Number(m[1]) })),
      inlineRule(/(?<!\\)(\*\*|(?<![\p{L}\p{N}])__)(\S(?:.*\S)?)\1$/u, marks.strong),
      inlineRule(/(?<!\\)(~~)(\S(?:.*\S)?)~~$/, marks.strike),
      inlineRule(/(?<![\\*])(\*)([^*\s](?:[^*]*[^*\s])?)\*$/, marks.em),
      inlineRule(/(?<![\\_\p{L}\p{N}])(_)([^_\s](?:[^_]*[^_\s])?)_$/u, marks.em),
      inlineRule(/(?<!\\)(`)([^`]+)`$/, marks.code),
      inlineRule(/(?<!\\)(\[)([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s]+)\)$/i, marks.link),
    ],
  }),
  keymap({
    "Mod-b": toggleMark(marks.strong),
    "Mod-i": toggleMark(marks.em),
    "Mod-`": toggleMark(marks.code),
    "Mod-z": undo,
    "Mod-Shift-z": redo,
    "Mod-y": redo,
    Backspace: undoInputRule,
    Enter: chainCommands(codeFence, splitListItem(nodes.list_item)),
    "Shift-Enter": chainCommands(exitCode, (state, dispatch) => {
      dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
      return true;
    }),
  }),
  keymap(baseKeymap),
];

function createState(body: string, atEnd = false) {
  const doc = parseMarkdown(body);
  return EditorState.create({
    doc,
    plugins,
    selection: atEnd ? Selection.atEnd(doc) : Selection.atStart(doc),
  });
}

export function formattedSlice(text: string) {
  if (!text.trim()) return null;
  const slice = markdownSlice(text);
  const first = slice.content.firstChild;
  if (
    first?.type === nodes.paragraph &&
    first.textContent === text &&
    first.childCount === 1 &&
    !first.firstChild?.marks.length
  )
    return null;
  return slice;
}

// Unformatted insertions (including dictation) inherit the selection's marks.
function replaceText(tr: Transaction, text: string) {
  const slice = !tr.selection.$from.parent.type.spec.code && formattedSlice(text);
  return slice ? tr.replaceSelection(slice) : tr.insertText(text);
}

export function insertText(view: EditorView, text: string, replaceBefore = 0) {
  const { state } = view;
  const tr = state.tr;
  if (replaceBefore)
    tr.setSelection(
      TextSelection.create(state.doc, state.selection.from - replaceBefore, state.selection.from),
    );
  view.dispatch(replaceText(tr, text).scrollIntoView());
}

// A rewrite streams over the same original selection each time. Document positions
// include block boundaries and are independent of the draft's Markdown delimiters.
export function rewriteSelection(view: EditorView) {
  const { state } = view;
  const { from, to, empty } = state.selection;
  if (empty) return null;
  return {
    text: state.doc.textBetween(from, to, "\n\n", "\n"),
    replace(text: string) {
      return serializeMarkdown(replaceText(state.tr, text).doc);
    },
  };
}

interface EditorProps {
  viewRef: RefObject<EditorView | null>;
  bodyRef: RefObject<HTMLDivElement | null>;
  body: string;
  hidden: boolean;
  busy: boolean;
  placeholder: string;
  onChange: (value: string) => void;
  onFiles: (files: File[]) => void;
  onSnippet: (shortcut: string) => boolean;
  onSelection: () => void;
}

export function MessageEditor(props: EditorProps) {
  const { viewRef, bodyRef, body, busy, hidden, placeholder } = props;
  const latest = useRef(props);
  const current = useRef(body);
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const mount = bodyRef.current!;
    const view = new EditorView(
      { mount },
      {
        state: createState(current.current),
        editable: () => !latest.current.busy,
        dispatchTransaction(tr) {
          view.updateState(view.state.apply(tr));
          if (tr.docChanged) {
            current.current = serializeMarkdown(view.state.doc);
            latest.current.onChange(current.current);
          }
          latest.current.onSelection();
        },
        handleDOMEvents: {
          // Let the compose scope handle its own shortcuts, including send and close.
          keydown: (_, event) =>
            event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey)),
          paste: (_, event) => {
            const files = Array.from(event.clipboardData?.files ?? []);
            if (!files.length) return false;
            event.preventDefault();
            latest.current.onFiles(files);
            return true;
          },
          drop: (_, event) => !!event.dataTransfer?.files.length,
        },
        handleKeyDown(view, event) {
          const { $from, empty } = view.state.selection;
          if (event.key !== "Tab" || event.shiftKey || !empty) return false;
          const before = $from.parent.textBetween(0, $from.parentOffset, "", "\n");
          const hit = /;([a-z0-9_-]{1,32})$/i.exec(before);
          return hit ? latest.current.onSnippet(hit[1]!) : false;
        },
        decorations: bareLinks,
        clipboardTextParser: markdownSlice,
        handleTextInput(view, from, to, text) {
          if (text.length < 2 || view.composing || view.state.selection.$from.parent.type.spec.code)
            return false;
          const slice = formattedSlice(text);
          if (!slice) return false;
          view.dispatch(view.state.tr.replaceRange(from, to, slice).scrollIntoView());
          return true;
        },
      },
    );
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [viewRef, bodyRef]);

  useLayoutEffect(() => {
    const view = viewRef.current!;
    // Only external changes (AI, Undo AI, a remote draft) replace editor state.
    // Normal keystrokes retain selection, IME composition and undo history.
    if (current.current !== body) {
      current.current = body;
      view.updateState(createState(body, true));
    }
    if (view.editable === busy) view.setProps({ editable: () => !busy });
  }, [viewRef, body, busy]);

  return (
    // biome-ignore lint/a11y/useSemanticElements: Rich text requires a contenteditable host.
    <div
      ref={bodyRef}
      id="ak-compose-body"
      className="ak-compose__text ak-message-editor"
      tabIndex={0}
      role="textbox"
      aria-label="Message"
      aria-multiline="true"
      aria-placeholder={placeholder}
      aria-readonly={busy}
      aria-busy={busy || undefined}
      hidden={hidden}
    />
  );
}
