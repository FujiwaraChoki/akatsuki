// Times as people say them, in the user's zone. `parseSnoozeInput` and the zone helpers have the semantics of
// apps/web/src/mail/snoozeTimes.ts (test/time.test.ts runs both side by side); `parseWhen` adds the phrasings of
// a spoken or typed command, and `untilPhrase` says a time back in words.

export interface ZonedParts {
  y: number;
  m: number; // 1-12
  d: number;
  h: number;
  min: number;
  /** 0 = Sunday. */
  weekday: number;
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const fmtCache = new Map<string, Intl.DateTimeFormat>();

function partsFormat(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function zonedParts(ms: number, tz: string): ZonedParts {
  const p = Object.fromEntries(
    partsFormat(tz)
      .formatToParts(ms)
      .map((x) => [x.type, x.value]),
  );
  return {
    y: Number(p.year),
    m: Number(p.month),
    d: Number(p.day),
    h: Number(p.hour) % 24,
    min: Number(p.minute),
    weekday: WEEKDAYS.indexOf(String(p.weekday).toLowerCase().slice(0, 3)),
  };
}

/** The UTC instant of a wall-clock time in `tz` (the earlier one when a DST change repeats it). */
export function wallToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d, h, min);
  const offsetAt = (t: number) => {
    const p = zonedParts(t, tz);
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - (t - (t % 60_000));
  };
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return t;
}

export interface Day {
  y: number;
  m: number;
  d: number;
}

/** Adds days to a calendar date (handles month and year ends). */
export function addDays(p: Day, days: number): Day {
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

export const MORNING_HOUR = 8;

export interface SnoozePreset {
  id: "later" | "tomorrow" | "weekend" | "next_week" | "month";
  label: string;
  at: number;
}

/** The preset list for `now` in `tz`. "Later today" only before 18:00; "This weekend" only on weekdays. */
export function snoozePresets(now: number, tz: string): SnoozePreset[] {
  const p = zonedParts(now, tz);
  const at = (date: Day, h = MORNING_HOUR) => wallToUtc(date.y, date.m, date.d, h, 0, tz);
  const out: SnoozePreset[] = [];
  if (p.h < 18) {
    const later = now + 3 * 3_600_000;
    out.push({ id: "later", label: "Later today", at: later - (later % (15 * 60_000)) });
  }
  out.push({ id: "tomorrow", label: "Tomorrow", at: at(addDays(p, 1)) });
  if (p.weekday >= 1 && p.weekday <= 5)
    out.push({ id: "weekend", label: "This weekend", at: at(addDays(p, 6 - p.weekday)) });
  const toMonday = (8 - p.weekday) % 7 || 7;
  out.push({ id: "next_week", label: "Next week", at: at(addDays(p, toMonday)) });
  const month = new Date(Date.UTC(p.y, p.m, Math.min(p.d, 28)));
  out.push({
    id: "month",
    label: "In a month",
    at: at({ y: month.getUTCFullYear(), m: month.getUTCMonth() + 1, d: month.getUTCDate() }),
  });
  return out;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "nov 3", "3 nov", "november 3rd at 2pm": the next such date (this year, or next year once it passed). */
function parseMonthDate(s: string, today: Day): { date: Day; time?: string } | null {
  const a = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?(?: (?:at )?(.+))?$/.exec(s);
  const b = /^(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]{3,9})\.?(?:,? (\d{4}))?(?: (?:at )?(.+))?$/.exec(s);
  const [monthWord, day, year, time] = a ? [a[1]!, a[2]!, a[3], a[4]] : b ? [b[2]!, b[1]!, b[3], b[4]] : [];
  if (!monthWord || !day) return null;
  const m = MONTHS.indexOf(monthWord.slice(0, 3)) + 1;
  const d = Number(day);
  if (m === 0 || d < 1 || d > 31) return null;
  let y = year ? Number(year) : today.y;
  if (!year && (m < today.m || (m === today.m && d < today.d))) y++;
  return { date: { y, m, d }, ...(time && { time }) };
}

function parseClock(s: string): { h: number; min: number } | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(s.trim().toLowerCase());
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    if (m[3] === "pm" && h !== 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
  } else if (h > 23) return null;
  return { h, min };
}

/**
 * Parses a typed snooze time: "3h", "2d", "1w", "45m"; "tonight"; "tomorrow [9am]"; a weekday ("fri 3pm");
 * a date ("2026-11-02 [9:30]"). Returns `null` when unrecognised or not in the future.
 */
export function parseSnoozeInput(input: string, now: number, tz: string): number | null {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^(?:on|at|until|till|by) /, "")
    .replace(/\b(an?|one) (minute|hour|day|week|month)\b/, "1 $2");
  if (!s) return null;
  const rel = /^(?:in )?(\d{1,3}) ?(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|weeks?|months?)$/.exec(s);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2]!;
    if (unit.startsWith("mo")) {
      const p = zonedParts(now, tz);
      const t = new Date(Date.UTC(p.y, p.m - 1 + n, Math.min(p.d, 28)));
      return n > 0
        ? wallToUtc(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), p.h, p.min, tz)
        : null;
    }
    const u = unit[0];
    const ms = u === "m" ? 60_000 : u === "h" ? 3_600_000 : u === "d" ? 86_400_000 : 7 * 86_400_000;
    return n > 0 ? now + n * ms : null;
  }
  const p = zonedParts(now, tz);
  const future = (t: number) => (t > now ? t : null);
  const at = (date: Day, h: number, min = 0) => wallToUtc(date.y, date.m, date.d, h, min, tz);
  /** Today at h:min, or tomorrow when that has passed. */
  const nextAt = (h: number, min = 0) => {
    const t = at(p, h, min);
    return t > now ? t : at(addDays(p, 1), h, min);
  };
  const named: Record<string, () => number | null> = {
    tonight: () => future(at(p, 19)),
    "this evening": () => nextAt(19),
    evening: () => nextAt(19),
    "end of day": () => nextAt(17),
    eod: () => nextAt(17),
    "this afternoon": () => nextAt(13),
    afternoon: () => nextAt(13),
    noon: () => nextAt(12),
    morning: () => nextAt(MORNING_HOUR),
    "tomorrow morning": () => at(addDays(p, 1), MORNING_HOUR),
    "tomorrow afternoon": () => at(addDays(p, 1), 13),
    "tomorrow evening": () => at(addDays(p, 1), 19),
    "this weekend": () => future(at(addDays(p, (6 - p.weekday + 7) % 7), MORNING_HOUR)),
    weekend: () => future(at(addDays(p, (6 - p.weekday + 7) % 7 || 7), MORNING_HOUR)),
    "next week": () => at(addDays(p, (8 - p.weekday) % 7 || 7), MORNING_HOUR),
    "next month": () => {
      const t = new Date(Date.UTC(p.y, p.m, 1));
      return at({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: 1 }, MORNING_HOUR);
    },
  };
  const hit = named[s];
  if (hit) return hit();
  const nextWd = /^next (sun|mon|tue|wed|thu|fri|sat)\w*(?: (?:at )?(.+))?$/.exec(s);
  if (nextWd) {
    const clock = nextWd[2] ? parseClock(nextWd[2]) : { h: MORNING_HOUR, min: 0 };
    if (!clock) return null;
    const wd = WEEKDAYS.indexOf(nextWd[1]!);
    const days = ((wd - p.weekday + 7) % 7 || 7) + (wd > p.weekday ? 7 : 0);
    return at(addDays(p, days), clock.h, clock.min);
  }
  const monthDate = parseMonthDate(s, p);
  if (monthDate) {
    const clock = monthDate.time ? parseClock(monthDate.time) : { h: MORNING_HOUR, min: 0 };
    if (!clock) return null;
    return future(at(monthDate.date, clock.h, clock.min));
  }
  const dayAndTime =
    /^(today|tomorrow|tmrw|sun\w*|mon\w*|tue\w*|wed\w*|thu\w*|fri\w*|sat\w*|\d{4}-\d{2}-\d{2})(?: (?:at )?(.+))?$/.exec(
      s,
    );
  if (!dayAndTime) {
    const clock = parseClock(s);
    if (!clock) return null;
    const today = wallToUtc(p.y, p.m, p.d, clock.h, clock.min, tz);
    if (today > now) return today;
    const t = addDays(p, 1);
    return wallToUtc(t.y, t.m, t.d, clock.h, clock.min, tz);
  }
  const clock = dayAndTime[2] ? parseClock(dayAndTime[2]) : { h: MORNING_HOUR, min: 0 };
  if (!clock) return null;
  const word = dayAndTime[1]!;
  let date: Day;
  if (word === "today") date = p;
  else if (word === "tomorrow" || word === "tmrw") date = addDays(p, 1);
  else if (/^\d{4}-/.test(word)) {
    const [y, m, d] = word.split("-").map(Number) as [number, number, number];
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    date = { y, m, d };
  } else {
    const wd = WEEKDAYS.indexOf(word.slice(0, 3));
    if (wd === -1) return null;
    date = addDays(p, (wd - p.weekday + 7) % 7 || 7);
  }
  return future(wallToUtc(date.y, date.m, date.d, clock.h, clock.min, tz));
}

// ───────────── phrasings of a command ─────────────

const DAY_MS = 86_400_000;
const WEEKDAY = "(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?";
const DAYPART: Record<string, string> = {
  morning: "8:00",
  noon: "12:00",
  midday: "12:00",
  lunchtime: "12:00",
  afternoon: "13:00",
  evening: "19:00",
  night: "19:00",
};
const PARTS = Object.keys(DAYPART).join("|");
const COUNT_WORDS: Record<string, string> = {
  two: "2",
  "a couple of": "2",
  "a couple": "2",
  three: "3",
  "a few": "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
};

const MONTH_NAME =
  /^(?:early )?(?:january|february|march|april|june|july|august|september|october|november|december)$/;
const pad = (n: number) => String(n).padStart(2, "0");
const isoDay = (d: Day) => `${d.y}-${pad(d.m)}-${pad(d.d)}`;
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Number words before a unit become digits: "a couple of days" → "2 days". */
const countsToDigits = (s: string) =>
  s.replace(
    /\b(a couple of|a couple|a few|two|three|four|five|six|seven|eight|nine|ten) (?=(?:minute|hour|day|week|month|year)s?\b)/g,
    (_, w: string) => `${COUNT_WORDS[w]} `,
  );

const HOURS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
/** "at nine" is 9:00, "at three" is 15:00: a spoken hour is one of the day. */
const spokenHour = (word: string): string => {
  const h = HOURS.indexOf(word) + 1;
  return `${h < 7 ? h + 12 : h}:00`;
};

/**
 * A future time from words: everything `parseSnoozeInput` takes, plus "Monday morning", "9am tomorrow", "the
 * 5th", "the day after tomorrow", "in a couple of days", "half an hour", "Friday next week", "after lunch",
 * "end of the week", "later today". Null when it is not a time, or the time has passed.
 */
export function parseWhen(input: string, now: number, tz: string): number | null {
  let s = countsToDigits(
    input
      .trim()
      .toLowerCase()
      .replace(/[.,!?]+$/, "")
      .replace(/,/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^(?:until|till|til) /, "")
      .replace(new RegExp(`\\bat (${HOURS.join("|")})$`), (_, w: string) => `at ${spokenHour(w)}`)
      .replace(/^(?:for|by|on|at|before|around) /, "")
      .replace(/^in the (?=morning|afternoon|evening)/, "")
      .replace(/^half an hour$|^in half an hour$/, "30 minutes")
      .replace(/^(?:in )?an hour and a half$/, "90 minutes")
      .replace(/ from (?:now|today)$/, "")
      .replace(/^the weekend$/, "weekend"),
  );
  const base = (x: string) => parseSnoozeInput(x, now, tz);
  const direct = base(s);
  if (direct !== null) return direct;

  const today = zonedParts(now, tz);
  if (s === "later today") return snoozePresets(now, tz).find((p) => p.id === "later")?.at ?? null;
  if (s === "first thing") s = "tomorrow";
  s = s.replace(/^first thing (?:on )?/, "").replace(/^the day after tomorrow/, isoDay(addDays(today, 2)));
  // "9am tomorrow", "noon on Friday", "morning of the 5th" → the day first.
  const swapped = new RegExp(`^(\\d{1,2}(?::\\d{2})? ?(?:am|pm)?|${PARTS}) (?:on |of )?(.+)$`).exec(s);
  if (swapped && !/^\d{1,2}$/.test(swapped[1]!)) s = `${swapped[2]} ${swapped[1]}`;
  // "8 tomorrow" after "at": a day follows, so the number is an hour.
  s = s.replace(new RegExp(`^(\\d{1,2}) (?:on )?(today|tomorrow|${WEEKDAY})$`), "$2 $1");
  // "until January" is its first morning. "may" alone is mostly the verb.
  const month = MONTH_NAME.test(s) ? MONTHS.indexOf(s.replace("early ", "").slice(0, 3)) + 1 : 0;
  if (month > 0) return base(isoDay({ y: today.y + (month > today.m ? 0 : 1), m: month, d: 1 }));
  s = s.replace(new RegExp(`(?<= )(?:at |in the )?(${PARTS})$`), (_, p: string) => DAYPART[p]!);
  s = s.replace(/^this (?=\d{1,2}:\d{2}$)/, "today ");

  const nextWeek = new RegExp(`^(?:next week (?:on )?(${WEEKDAY})|(${WEEKDAY}) next week)(?: (.+))?$`).exec(
    s,
  );
  if (nextWeek) {
    const wd = WEEKDAYS.indexOf((nextWeek[1] ?? nextWeek[2])!.slice(0, 3));
    const monday = addDays(today, (8 - today.weekday) % 7 || 7);
    return base(`${isoDay(addDays(monday, (wd + 6) % 7))} ${nextWeek[3] ?? ""}`.trim());
  }
  const ordinal = /^(?:the )?(\d{1,2})(?:st|nd|rd|th)( of next month)?(?: (?:at )?(.+))?$/.exec(s);
  if (ordinal) {
    const day = Number(ordinal[1]);
    for (let i = ordinal[2] ? 1 : 0; i <= 12; i++) {
      const month = new Date(Date.UTC(today.y, today.m - 1 + i, 1));
      const d = { y: month.getUTCFullYear(), m: month.getUTCMonth() + 1, d: day };
      if (day < 1 || day > daysInMonth(d.y, d.m)) continue;
      const at = base(`${isoDay(d)} ${ordinal[3] ?? ""}`.trim());
      if (at !== null) return at;
      if (ordinal[2]) return null;
    }
    return null;
  }
  const end = /^(?:the )?(?:end of (?:the |this )?(day|week|month)|(eow|eom))$/.exec(s);
  if (end) {
    const unit = end[1] ?? (end[2] === "eow" ? "week" : "month");
    if (unit === "day") return base("eod");
    if (unit === "week") return (today.weekday === 5 ? base("today 17:00") : null) ?? base("friday 17:00");
    return base(`${isoDay({ y: today.y, m: today.m, d: daysInMonth(today.y, today.m) })} 17:00`);
  }
  const after = /^after (.+)$/.exec(s);
  if (after) {
    if (/^(?:the )?weekend$/.test(after[1]!)) return base("next week");
    if (after[1] === "lunch") return base("afternoon");
    if (after[1] === "work") return base("18:00");
    const day = parseWhen(after[1]!, now, tz);
    return day === null ? null : base(isoDay(addDays(zonedParts(day, tz), 1)));
  }
  return base(s);
}

const TIME_HEAD = new RegExp(
  `^(?:until|till|til|by|on|at|in|for|to|before|after|tomorrow|tmrw|tonight|today|next|this|later|end|eod|first|the|noon|${WEEKDAY}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|\\d.*)$`,
);

export interface FoundWhen {
  /** The line without the time. */
  rest: string;
  at: number;
  /** The words that named the time. */
  phrase: string;
}

/** Finds the time in a line: "until …" first, then the end of the line, then anywhere. */
export function findWhen(line: string, now: number, tz: string): FoundWhen | null {
  const words = line.trim().split(/\s+/);
  const lower = words.map((w) => w.toLowerCase().replace(/[.,!?]+$/, ""));
  const attempt = (i: number, j: number): FoundWhen | null => {
    const phrase = words.slice(i, j).join(" ");
    // A bare number is only a time after "until", "at" or "by".
    if (/^(?:(?:for|in|on|to|the|after|before) )?\d{1,2}$/i.test(phrase)) return null;
    const at = parseWhen(lower[i] === "to" ? words.slice(i + 1, j).join(" ") : phrase, now, tz);
    if (at === null) return null;
    return { rest: [...words.slice(0, i), ...words.slice(j)].join(" "), at, phrase };
  };
  const longest = (i: number) => {
    for (let j = Math.min(words.length, i + 8); j > i; j--) {
      const hit = attempt(i, j);
      if (hit) return hit;
    }
    return null;
  };
  for (let i = 0; i < words.length; i++)
    if (/^(?:until|till|til)$/.test(lower[i]!)) {
      const hit = longest(i);
      if (hit) return hit;
    }
  for (let i = Math.max(0, words.length - 8); i < words.length; i++)
    if (TIME_HEAD.test(lower[i]!)) {
      const hit = attempt(i, words.length);
      if (hit) return hit;
    }
  for (let i = 0; i < words.length; i++)
    if (TIME_HEAD.test(lower[i]!)) {
      const hit = longest(i);
      if (hit) return hit;
    }
  return null;
}

// ───────────── past ranges ("from last week", "since Monday") ─────────────

/** `[from, to)` in ms. */
export interface TimeRange {
  from: number;
  to: number;
}

export const dayStartOf = (now: number, tz: string): number => {
  const p = zonedParts(now, tz);
  return wallToUtc(p.y, p.m, p.d, 0, 0, tz);
};

/** "today", "yesterday", "this week", "last month", "the last 3 days", "Monday", "November", "5 November". */
export function pastRange(input: string, now: number, tz: string): TimeRange | null {
  const s = countsToDigits(
    input
      .trim()
      .toLowerCase()
      .replace(/^(?:the|on) /, "")
      .replace(/\s+/g, " "),
  );
  const p = zonedParts(now, tz);
  const at = (d: Day) => wallToUtc(d.y, d.m, d.d, 0, 0, tz);
  const days = (from: number, length: number): TimeRange => ({
    from: at(addDays(p, from)),
    to: at(addDays(p, from + length)),
  });
  const months = (from: number): TimeRange => {
    const first = (i: number) => {
      const d = new Date(Date.UTC(p.y, p.m - 1 + i, 1));
      return at({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: 1 });
    };
    return { from: first(from), to: first(from + 1) };
  };
  const sinceMonday = (p.weekday + 6) % 7;
  if (s === "today" || s === "this morning") return days(0, 1);
  if (s === "yesterday") return days(-1, 1);
  if (s === "this week") return days(-sinceMonday, 7);
  if (s === "last week") return days(-sinceMonday - 7, 7);
  if (s === "this month") return months(0);
  if (s === "last month") return months(-1);
  const last = /^(?:last|past) (?:(\d{1,3}) )?(day|week|month)s?$/.exec(s);
  if (last) {
    const unit = last[2] === "day" ? 1 : last[2] === "week" ? 7 : 30;
    return { from: now - Number(last[1] ?? 1) * unit * DAY_MS, to: now + 1 };
  }
  const weekday = new RegExp(`^(?:last )?(${WEEKDAY})$`).exec(s);
  if (weekday) {
    const wd = WEEKDAYS.indexOf(weekday[1]!.slice(0, 3));
    return days(-((p.weekday - wd + 7) % 7 || 7), 1);
  }
  const month = /^(?:last )?([a-z]{3,9})(?: (\d{4}))?$/.exec(s);
  const monthIndex = month ? MONTH_NAMES.findIndex((m) => isMonth(month[1]!, m)) : -1;
  if (month && monthIndex >= 0) {
    const years = month[2] ? Number(month[2]) - p.y : monthIndex + 1 > p.m ? -1 : 0;
    return months(years * 12 + monthIndex + 1 - p.m);
  }
  const date = /^(\d{4}-\d{2}-\d{2})$/.exec(s) ? s.split("-").map(Number) : null;
  if (date) return dayRange({ y: date[0]!, m: date[1]!, d: date[2]! }, tz);
  const named = parseMonthDate(s, { y: p.y - 1, m: p.m, d: p.d + 1 });
  return named && !named.time ? dayRange(named.date, tz) : null;
}

const dayRange = (d: Day, tz: string): TimeRange => {
  const n = addDays(d, 1);
  return { from: wallToUtc(d.y, d.m, d.d, 0, 0, tz), to: wallToUtc(n.y, n.m, n.d, 0, 0, tz) };
};

const isMonth = (word: string, name: string) =>
  word === name.toLowerCase() ||
  word === name.toLowerCase().slice(0, 3) ||
  (word === "sept" && name === "September");

/** "a week", "2 weeks", "10 days" as ms. */
export function spanOf(input: string): number | null {
  const m = /^(?:(\d{1,3})|an?|one) (day|week|month|year)s?$/.exec(
    countsToDigits(input.trim().toLowerCase()),
  );
  if (!m) return null;
  const unit = { day: 1, week: 7, month: 30, year: 365 }[m[2] as "day" | "week" | "month" | "year"];
  return Number(m[1] ?? 1) * unit * DAY_MS;
}

// ───────────── saying a time ─────────────

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Calendar days from `now` to `at` in the zone (yesterday is -1). */
export function daysBetween(now: number, at: number, tz: string): number {
  const a = zonedParts(now, tz);
  const b = zonedParts(at, tz);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY_MS);
}

/** "5 January", with the year when it is not this one. */
export function dayAndMonth(at: number, now: number, tz: string): string {
  const p = zonedParts(at, tz);
  return `${p.d} ${MONTH_NAMES[p.m - 1]}${p.y === zonedParts(now, tz).y ? "" : ` ${p.y}`}`;
}

/** What follows "until": "Monday", "tomorrow", "this evening", "15:00", "5 January at 14:30". Mornings are plain. */
export function untilPhrase(at: number, now: number, tz: string): string {
  const p = zonedParts(at, tz);
  const clock = `${pad(p.h)}:${pad(p.min)}`;
  const days = daysBetween(now, at, tz);
  if (days === 0) return clock === "19:00" ? "this evening" : clock;
  const day =
    days === 1
      ? "tomorrow"
      : days > 1 && days < 7
        ? DAY_NAMES[p.weekday]!
        : days === 7
          ? `next ${DAY_NAMES[p.weekday]}`
          : dayAndMonth(at, now, tz);
  if (p.h === MORNING_HOUR && p.min === 0) return day;
  if (days < 7 && clock === "13:00") return `${day} afternoon`;
  if (days < 7 && clock === "19:00") return `${day} evening`;
  return `${day} at ${clock}`;
}

/** The same with its preposition: "on Monday", "tomorrow", "at 15:00", "this evening". */
export function onPhrase(at: number, now: number, tz: string): string {
  const s = untilPhrase(at, now, tz);
  if (/^\d\d:/.test(s)) return `at ${s}`;
  return /^(?:tomorrow|this|next)/.test(s) ? s : `on ${s}`;
}
