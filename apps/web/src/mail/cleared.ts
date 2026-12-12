// Inbox zero shows the number of conversations cleared from the inbox today.
const clearedKey = (now: number) => `ak:cleared:${new Date(now).toDateString()}`;

/** Notes `n` conversations leaving the inbox (archive, snooze, trash, move). */
export function noteCleared(n: number, now = Date.now()): void {
  if (n <= 0) return;
  try {
    localStorage.setItem(clearedKey(now), String(clearedToday(now) + n));
  } catch {
    /* storage off */
  }
}

export function clearedToday(now = Date.now()): number {
  try {
    return Number(localStorage.getItem(clearedKey(now)) ?? 0) || 0;
  } catch {
    return 0;
  }
}
