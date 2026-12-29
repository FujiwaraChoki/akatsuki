// Labels for one conversation or several: press one to put it on or take it off, or type a new name.
import { useState } from "react";
import type { ThreadRow } from "../../backend/types.ts";
import { Item, Menu } from "../kit/Menu.tsx";
import { useMail } from "../state/mail.tsx";

export function Labels({
  rows,
  anchor,
  onClose,
  onDone,
}: {
  rows: readonly ThreadRow[];
  anchor: HTMLElement | null;
  onClose: () => void;
  /** Something was chosen. */
  onDone?: () => void;
}) {
  const { labels, act, label } = useMail();
  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const boxes = new Set(rows.map((r) => r.accountId));
  // One line for each name, also when two mailboxes have it.
  const names = new Map<string, string>();
  for (const l of labels)
    if (boxes.has(l.accountId) && l.kind !== "system" && !l.role && !names.has(l.name.toLowerCase()))
      names.set(l.name.toLowerCase(), l.name);
  const own = [...names.values()].sort((a, b) => a.localeCompare(b));
  const list = own.filter((n) => n.toLowerCase().includes(q));
  const keys = (name: string, row: ThreadRow) =>
    labels.filter((l) => l.accountId === row.accountId && l.name.toLowerCase() === name.toLowerCase());
  const on = (name: string) => rows.every((r) => keys(name, r).some((l) => r.labelKeys.includes(l.labelKey)));
  const put = (name: string) => {
    onClose();
    void label(rows, name);
    onDone?.();
  };
  return (
    <Menu anchor={anchor} label="Labels" onClose={onClose}>
      <p className="pa-menu__title">Labels</p>
      <div className="pa-menu__field">
        <input
          className="pa-field"
          data-autofocus
          aria-label="Find or make a label"
          placeholder={own.length > 0 ? "Find or make one" : "Name a new label"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !q) return;
            e.preventDefault();
            const hit = list[0] ?? text.trim();
            if (on(hit)) onClose();
            else put(hit);
          }}
        />
      </div>
      {list.map((name) => (
        <Item
          key={name}
          hint={on(name) ? "Take off" : undefined}
          onSelect={() => {
            if (!on(name)) return put(name);
            onClose();
            act(rows, (a, row) => a.removeLabel(keys(name, row)[0]!._id), null, { say: `Took ${name} off.` });
            onDone?.();
          }}
        >
          {name}
        </Item>
      ))}
      {q && !names.has(q) && <Item onSelect={() => put(text.trim())}>{`Make “${text.trim()}”`}</Item>}
    </Menu>
  );
}
