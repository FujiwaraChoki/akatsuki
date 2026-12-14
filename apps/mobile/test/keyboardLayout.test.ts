import { describe, expect, it } from "vitest";
import { focusedFieldOffset, replyScrollOffset, sheetKeyboardInset } from "../src/vm/keyboardLayout.ts";

describe("composer keyboard overlap", () => {
  it("keeps the toolbar above the keyboard when the iPhone sheet starts below the status bar", () => {
    const sheet = { y: 62, height: 790 };
    expect(sheetKeyboardInset(sheet, { screenY: 515, height: 337 })).toBe(337);
  });

  it("only lifts the overlapping part of a centered iPad sheet", () => {
    const sheet = { y: 112, height: 800 };
    expect(sheetKeyboardInset(sheet, { screenY: 724, height: 300 })).toBe(188);
    expect(sheetKeyboardInset(sheet, { screenY: 980, height: 44 })).toBe(0);
    expect(sheetKeyboardInset(sheet, { screenY: 380, height: 240 })).toBe(0);
  });
});

describe("moving between fields with the keyboard already open", () => {
  it("scrolls just far enough to see the lower edge of a reply below expanded recipients", () => {
    expect(focusedFieldOffset({ y: 294, height: 160 }, 70, 260)).toBe(194);
  });

  it("preserves the current scroll position for visible fields and reveals earlier fields", () => {
    const subject = { y: 114, height: 54 };
    expect(focusedFieldOffset(subject, 48, 210)).toBe(48);
    expect(focusedFieldOffset(subject, 209, 210)).toBe(114);
    expect(focusedFieldOffset(subject, 48, 0)).toBe(48);
  });

  it("keeps the input at the end of a tall recipient list visible", () => {
    expect(focusedFieldOffset({ y: 0, height: 420 }, 0, 160)).toBe(260);
  });
});

describe("inline reply on Home", () => {
  it("anchors to the editor below a long preview without jumping on every line", () => {
    const box = { y: 470, height: 190 };
    expect(replyScrollOffset(box, 440)).toBe(390);
    expect(replyScrollOffset({ ...box, height: 240 }, 440)).toBe(390);
  });

  it("gives up preview space to keep Send visible when the keyboard leaves little room", () => {
    const box = { y: 180, height: 220 };
    expect(replyScrollOffset(box, 248)).toBe(152);
    expect(replyScrollOffset(box, 180)).toBe(220);
    expect(replyScrollOffset(box, 130)).toBe(224);
  });
});
