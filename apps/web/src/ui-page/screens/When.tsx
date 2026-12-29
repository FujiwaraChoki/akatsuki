// "Until when?" The usual moments, and a field that understands "friday 9am". For Later, reminders and Send later.
import { capitalize, onPhrase, parseWhen, snoozePresets, untilPhrase } from "@akatsuki/pilot";
import { useState } from "react";
import { Item, Menu } from "../kit/Menu.tsx";
import { moment } from "../kit/text.ts";
import { useMail } from "../state/mail.tsx";

export function When({
  title,
  anchor,
  onPick,
  onClose,
}: {
  title: string;
  anchor: HTMLElement | null;
  onPick: (at: number) => void;
  onClose: () => void;
}) {
  const { tz } = useMail();
  const [now] = useState(() => Date.now());
  const [text, setText] = useState("");
  const at = text.trim() ? parseWhen(text, now, tz) : null;
  const pick = (ms: number) => {
    onClose();
    onPick(ms);
  };
  return (
    <Menu anchor={anchor} label={title} onClose={onClose}>
      <p className="pa-menu__title">{title}</p>
      <div className="pa-menu__field">
        <input
          className="pa-field"
          data-autofocus
          aria-label="Say when"
          placeholder="Friday at 9"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && at !== null) {
              e.preventDefault();
              pick(at);
            }
          }}
        />
      </div>
      {text.trim() ? (
        at === null ? (
          <p className="pa-menu__text">That is not a time I know. Try “tomorrow at 14:00”.</p>
        ) : (
          <Item onSelect={() => pick(at)}>{capitalize(untilPhrase(at, now, tz))}</Item>
        )
      ) : (
        snoozePresets(now, tz).map((p) => (
          <Item key={p.label} onSelect={() => pick(p.at)} hint={moment(p.at, now, tz)}>
            {p.label}
          </Item>
        ))
      )}
    </Menu>
  );
}

export const sendLabel = (at: number | null, now: number, tz: string): string =>
  at === null ? "Send" : `Send ${onPhrase(at, now, tz)}`;
