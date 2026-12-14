// All positions are in points. Sheet and keyboard rectangles use window coordinates.
interface Box {
  y: number;
  height: number;
}

/** A centered iPad sheet may end well above the window's bottom. An undocked keyboard
 * leaves that edge clear, so moving the whole composer up would waste usable space. */
export function sheetKeyboardInset(sheet: Box, keyboard: { screenY: number; height: number }): number {
  const bottom = sheet.y + sheet.height;
  if (keyboard.screenY + keyboard.height < bottom - 1) return 0;
  return Math.min(sheet.height, keyboard.height, Math.max(0, bottom - keyboard.screenY));
}

/** Scroll a form only enough to reveal the active input. When a recipient list wraps past
 * the viewport height, the editable part is at the bottom of the field. */
export function focusedFieldOffset(box: Box, offset: number, viewportHeight: number): number {
  if (viewportHeight <= 0 || box.height <= 0) return offset;
  return Math.max(0, box.y + box.height - viewportHeight, Math.min(offset, box.y));
}

/** Relative to the Home item's top. Keep up to 80 points of preview, then let the 44-point
 * recipient row scroll away on especially short screens to prioritize the editor and Send. */
export function replyScrollOffset(box: Box, available: number): number {
  return box.y - Math.max(-44, Math.min(80, available - box.height));
}
