// Reading split (list beside the conversation) for wide windows: iPhone Duo open, iPad, Android foldables.
// Pure so the rules are testable; the component feeds it the window width and the fold the system reports.

/** A vertical fold (UIKit reserved division / Jetpack FoldingFeature) in the split's own coordinates. */
export interface Fold {
  x: number;
  width: number;
}

export type SplitLayout =
  | { mode: "single" }
  /** `gap` is the fold's width when the split sits on the fold, else 0 (a hairline divides the panes). */
  | { mode: "split"; listWidth: number; gap: number; onFold: boolean };

/** Narrowest pane worth showing: one thread row (avatar, sender, subject, time) still reads at this width. */
export const MIN_PANE = 300;
/** Below this a window is compact (folded Duo, iPhone, iPad Slide Over) and shows one column. */
export const SPLIT_MIN_WIDTH = 700;
const LIST_MIN = 320;
const LIST_MAX = 420;
const LIST_SHARE = 0.38;

/**
 * `width` is the window; `insets` are its side safe areas (the vertical bar rail, the notch in landscape), which the
 * list's own screen pads, so the list gets that much more room.
 */
export function splitLayout(
  width: number,
  fold: Fold | null,
  insets: { left: number; right: number } = { left: 0, right: 0 },
): SplitLayout {
  // On a fold, the panes meet at it: nothing ever sits in the crease, and each half is one page of the book.
  if (fold && fold.x >= MIN_PANE && width - fold.x - fold.width >= MIN_PANE) {
    return { mode: "split", listWidth: Math.round(fold.x), gap: Math.round(fold.width), onFold: true };
  }
  const usable = width - insets.left - insets.right;
  if (usable < SPLIT_MIN_WIDTH) return { mode: "single" };
  const listWidth = insets.left + Math.round(Math.min(LIST_MAX, Math.max(LIST_MIN, usable * LIST_SHARE)));
  return { mode: "split", listWidth, gap: 0, onFold: false };
}

/** Compact portrait windows use the glass dock. Landscape and two-pane windows keep the native tabs. */
export function mailDockLayout(
  width: number,
  height: number,
  fold: Fold | null,
  insets: { left: number; right: number },
): boolean {
  return width < height && splitLayout(width, fold, insets).mode === "single";
}

/**
 * Where the pane goes after the open conversation leaves the list (archive, trash, snooze...): the next one down,
 * else the one above, else nothing. `order` is the list as it was when the action ran.
 */
export function nextAfter(order: readonly string[], id: string): string | null {
  const i = order.indexOf(id);
  if (i < 0) return null;
  return order[i + 1] ?? order[i - 1] ?? null;
}

/**
 * Horizontal room for a sheet or toast that spans the window: clear of the vertical bar rail (84pt on one edge of
 * a folded Duo or a Duo in landscape) and, on an open Duo, entirely on the trailing side of the fold.
 */
export function overlayFrame(
  width: number,
  insets: { left: number; right: number },
  fold: Fold | null,
): { left: number; right: number } {
  if (fold && fold.x >= MIN_PANE && width - fold.x - fold.width >= MIN_PANE) {
    return { left: Math.round(fold.x + fold.width), right: insets.right };
  }
  return { left: insets.left, right: insets.right };
}
