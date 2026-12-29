// "When?" in the person's own words, with the usual answers below. The same picker puts a conversation off, sets a
// reminder and schedules a message.
import { daysBetween, onPhrase, parseSnoozeInput, snoozePresets, zonedParts } from "@akatsuki/pilot";
import { useRef } from "react";
import type { Anchor } from "./Layer.tsx";
import { Picker } from "./Picker.tsx";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** "12:00", "Thu 08:00", "23 Jan 08:00". */
export function shortWhen(at: number, now: number, tz: string): string {
  const p = zonedParts(at, tz);
  const clock = `${two(p.h)}:${two(p.min)}`;
  const days = daysBetween(now, at, tz);
  if (days === 0) return clock;
  if (days > 0 && days < 7) return `${WEEKDAYS[p.weekday]} ${clock}`;
  return `${p.d} ${MONTHS[p.m - 1]} ${clock}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface TimePickerProps {
  open: boolean;
  onClose: () => void;
  onPick: (at: number) => void;
  /** What the time is for: "Bring it back", "Send later". */
  label: string;
  tz: string;
  anchor?: Anchor;
  align?: "start" | "end";
}

export function TimePicker({ onPick, tz, ...rest }: TimePickerProps) {
  // The times do not move while the list is open.
  const opened = useRef(0);
  if (rest.open && !opened.current) opened.current = Date.now();
  if (!rest.open) opened.current = 0;
  const now = opened.current;
  return (
    <Picker
      {...rest}
      placeholder="Friday at 10, in two weeks"
      options={(query) => {
        const row = (id: string, label: string, at: number) => ({
          id,
          label,
          hint: shortWhen(at, now, tz),
          onPick: () => onPick(at),
        });
        const typed = query.trim().toLowerCase();
        const presets = snoozePresets(now, tz).map((p) => row(p.id, p.label, p.at));
        if (!typed) return presets;
        const at = parseSnoozeInput(query, now, tz);
        const near = presets.filter((p) => p.label.toLowerCase().includes(typed));
        return at === null ? near : [row("typed", capital(onPhrase(at, now, tz)), at)];
      }}
      empty={() => "Try a day or a time, like “tomorrow at 9”."}
    />
  );
}
