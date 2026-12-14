import { IconButton } from "@akatsuki/ui";
import { lift, setBlockType, toggleMark, wrapIn } from "prosemirror-commands";
import { liftListItem, wrapInList } from "prosemirror-schema-list";
import type { Command } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { useEffect, useRef, useState } from "react";
import { IconClose } from "../components/Icons.tsx";
import { schema, validLink } from "./editorMarkdown.ts";

const { nodes, marks } = schema;

const tools = [
  ["strong", "Bold", "M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z"],
  ["em", "Italic", "M10 4h9M5 20h9M14.5 4l-5 16"],
  ["strike", "Strikethrough", "M17 6c-2-4-11-3-10 2 .2 1 1 2 3 3m5 2c6 3 0 10-8 5M3 12h18"],
  ["code", "Inline code", "M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"],
  ["link", "Link", "M10 14l4-4m-5 1-3 3a4 4 0 0 0 6 6l3-3m0-4 3-3a4 4 0 0 0-6-6L9 7"],
  ["bullet_list", "Bulleted list", "M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"],
  ["ordered_list", "Numbered list", "M10 6h11M10 12h11M10 18h11M3 4l2-1v6m-2 6a2 2 0 1 1 3 2l-3 3h4"],
  ["blockquote", "Quote", "M4 4v16M9 6h12M9 12h12M9 18h7"],
] as const;

export function Formatting({ view }: { view: EditorView }) {
  const { state } = view;
  const { $from, from, to, empty } = state.selection;
  const [url, setUrl] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (url !== null) input.current?.focus();
  }, [url]);
  function run(command: Command) {
    command(view.state, view.dispatch);
    view.focus();
  }
  function removeLinkAtCaret() {
    const link = marks.link.isInSet($from.marks());
    if (!link) return;
    const { parent, parentOffset } = $from;
    let start = parentOffset;
    let end = parentOffset;
    while (start > 0) {
      const { node, offset } = parent.childBefore(start);
      if (!node || !link.isInSet(node.marks)) break;
      start = offset;
    }
    while (end < parent.content.size) {
      const { node, offset } = parent.childAfter(end);
      if (!node || !link.isInSet(node.marks)) break;
      end = offset + node.nodeSize;
    }
    view.dispatch(state.tr.removeMark($from.start() + start, $from.start() + end, link));
    view.focus();
  }
  function closeLink() {
    setUrl(null);
    view.focus();
  }

  if (url !== null)
    return (
      <form
        className="ak-format"
        onSubmit={(event) => {
          event.preventDefault();
          if (!validLink(url)) return;
          const tr = state.tr;
          if (empty) tr.insertText(url);
          tr.addMark(from, empty ? from + url.length : to, marks.link.create({ href: url }));
          view.dispatch(tr);
          closeLink();
        }}
      >
        <input
          className="ak-input"
          aria-label="Link address"
          placeholder="https://… or mailto:…"
          ref={input}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              closeLink();
            }
            if (event.key === "Enter") event.stopPropagation();
          }}
        />
        <button type="submit" className="ak-textbutton" disabled={!validLink(url)}>
          Apply
        </button>
        <IconButton label="Cancel link" icon={<IconClose />} onClick={closeLink} />
      </form>
    );

  const ancestors = Array.from({ length: $from.depth }, (_, i) => $from.node(i + 1).type);
  const code = $from.parent.type === nodes.code_block;
  return (
    <fieldset className="ak-format">
      <legend className="ak-visually-hidden">Formatting</legend>
      <select
        aria-label="Text style"
        value={code ? "code" : ($from.parent.attrs.level ?? "0")}
        disabled={ancestors.includes(nodes.list_item)}
        onChange={(event) => {
          const value = event.target.value;
          run(
            value === "code"
              ? setBlockType(nodes.code_block)
              : value === "0"
                ? setBlockType(nodes.paragraph)
                : setBlockType(nodes.heading, { level: Number(value) }),
          );
        }}
      >
        <option value="0">Normal</option>
        <option value="1">Heading 1</option>
        <option value="2">Heading 2</option>
        <option value="3">Heading 3</option>
        <option value="code">Code block</option>
      </select>
      {tools.map(([name, label, path]) => {
        const mark = marks[name];
        const active = mark
          ? empty
            ? !!mark.isInSet(state.storedMarks ?? $from.marks())
            : state.doc.rangeHasMark(from, to, mark)
          : ancestors.includes(nodes[name]!);
        let command: Command;
        if (name === "blockquote") command = active ? lift : wrapIn(nodes.blockquote);
        else if (name === "ordered_list" || name === "bullet_list")
          command = active ? liftListItem(nodes.list_item) : wrapInList(nodes[name]);
        else command = toggleMark(mark!);
        return (
          <IconButton
            key={name}
            label={name === "link" && active ? "Remove link" : label}
            icon={
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={name === "strong" ? 3 : 2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={path} />
              </svg>
            }
            pressed={active}
            disabled={code || !command(state)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (name === "link" && !active) setUrl("");
              else if (name === "link" && empty) removeLinkAtCaret();
              else run(command);
            }}
          />
        );
      })}
    </fieldset>
  );
}
