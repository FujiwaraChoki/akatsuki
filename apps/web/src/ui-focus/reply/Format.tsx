// Formatting for someone writing by hand: the few things a letter needs, and Markdown for the rest.
import { lift, toggleMark, wrapIn } from "prosemirror-commands";
import type { NodeType } from "prosemirror-model";
import { liftListItem, wrapInList } from "prosemirror-schema-list";
import type { Command, EditorState } from "prosemirror-state";
import { type RefObject, useState } from "react";
import { schema, validLink } from "../../compose/editorMarkdown.ts";
import { Button, IconAction, TextAction } from "../kit/controls.tsx";
import type { IconName } from "../kit/Icon.tsx";
import { Dialog } from "../kit/Layer.tsx";
import type { EditorHandle } from "./Editor.tsx";

const { nodes, marks } = schema;

const inside = (state: EditorState, type: NodeType): boolean => {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === type) return true;
  return false;
};
const list =
  (type: NodeType): Command =>
  (state, dispatch, view) =>
    inside(state, type)
      ? liftListItem(nodes.list_item)(state, dispatch, view)
      : wrapInList(type)(state, dispatch, view);

const TOOLS: { icon: IconName; label: string; run: Command; on: (s: EditorState) => boolean }[] = [
  { icon: "bold", label: "Bold", run: toggleMark(marks.strong), on: (s) => hasMark(s, "strong") },
  { icon: "italic", label: "Italic", run: toggleMark(marks.em), on: (s) => hasMark(s, "em") },
  { icon: "list", label: "List", run: list(nodes.bullet_list), on: (s) => inside(s, nodes.bullet_list) },
  {
    icon: "numbers",
    label: "Numbered list",
    run: list(nodes.ordered_list),
    on: (s) => inside(s, nodes.ordered_list),
  },
  {
    icon: "quote",
    label: "Quote",
    run: (s, d, v) => (inside(s, nodes.blockquote) ? lift(s, d) : wrapIn(nodes.blockquote)(s, d, v)),
    on: (s) => inside(s, nodes.blockquote),
  },
];

function hasMark(state: EditorState, name: "strong" | "em" | "link"): boolean {
  const { from, to, empty, $from } = state.selection;
  return empty
    ? !!marks[name].isInSet(state.storedMarks ?? $from.marks())
    : state.doc.rangeHasMark(from, to, marks[name]);
}

export function Format({ editor }: { editor: RefObject<EditorHandle | null> }) {
  const [link, setLink] = useState<string | null>(null);
  const view = editor.current?.view;
  const state = view?.state;
  const run = (command: Command) => {
    if (!view) return;
    command(view.state, view.dispatch, view);
    view.focus();
  };
  const setHref = () => {
    if (!view || !link || !validLink(link)) return;
    const { empty } = view.state.selection;
    const mark = marks.link.create({ href: link });
    view.dispatch(
      empty
        ? view.state.tr.replaceSelectionWith(schema.text(link, [mark]), false)
        : view.state.tr.addMark(view.state.selection.from, view.state.selection.to, mark),
    );
    setLink(null);
    view.focus();
  };
  return (
    <div className="fo-format" role="toolbar" aria-label="Formatting">
      {TOOLS.map((t) => (
        <IconAction
          key={t.label}
          icon={t.icon}
          label={t.label}
          pressed={!!state && t.on(state)}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => run(t.run)}
        />
      ))}
      <IconAction
        icon="link"
        label="Link"
        pressed={!!state && hasMark(state, "link")}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => (state && hasMark(state, "link") ? run(toggleMark(marks.link)) : setLink("https://"))}
      />
      <Dialog
        open={link !== null}
        onClose={() => setLink(null)}
        title="Link"
        actions={
          <>
            <TextAction onClick={() => setLink(null)}>Cancel</TextAction>
            <Button quiet disabled={!link || !validLink(link)} onClick={setHref}>
              Add the link
            </Button>
          </>
        }
      >
        <div className="fo-say">
          <input
            data-autofocus
            className="fo-field"
            type="url"
            aria-label="Address of the page"
            value={link ?? ""}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              setHref();
            }}
          />
        </div>
      </Dialog>
    </div>
  );
}
