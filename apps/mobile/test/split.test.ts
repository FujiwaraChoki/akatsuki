import { describe, expect, it } from "vitest";
import { mailDockLayout, nextAfter, overlayFrame, splitLayout } from "../src/vm/split";

describe("reading split", () => {
  it("keeps the compact dock off landscape and unfolded two-pane windows", () => {
    const flat = { left: 0, right: 0 };
    expect(mailDockLayout(393, 852, null, flat)).toBe(true);
    expect(mailDockLayout(667, 375, null, flat)).toBe(false);
    expect(mailDockLayout(744, 1024, null, flat)).toBe(false);
    expect(mailDockLayout(744, 1024, null, { left: 84, right: 0 })).toBe(true);
    expect(mailDockLayout(680, 900, { x: 334, width: 12 }, flat)).toBe(false);
  });

  it("shows one column on compact windows", () => {
    expect(splitLayout(393, null)).toEqual({ mode: "single" });
    expect(splitLayout(699, null)).toEqual({ mode: "single" });
  });

  it("puts the list beside the conversation on wide windows", () => {
    expect(splitLayout(744, null)).toEqual({ mode: "split", listWidth: 320, gap: 0, onFold: false });
    expect(splitLayout(1024, null)).toEqual({ mode: "split", listWidth: 389, gap: 0, onFold: false });
    expect(splitLayout(1366, null)).toEqual({ mode: "split", listWidth: 420, gap: 0, onFold: false });
  });

  it("leaves the list its width beside the vertical bar rail", () => {
    expect(splitLayout(744, null, { left: 84, right: 0 })).toEqual({ mode: "single" });
    expect(splitLayout(932, null, { left: 84, right: 0 })).toEqual({
      mode: "split",
      listWidth: 406,
      gap: 0,
      onFold: false,
    });
  });

  it("meets at the fold, even on a window narrower than the width rule", () => {
    expect(splitLayout(680, { x: 334, width: 12 })).toEqual({
      mode: "split",
      listWidth: 334,
      gap: 12,
      onFold: true,
    });
  });

  it("ignores a fold that would leave a side too narrow", () => {
    expect(splitLayout(800, { x: 120, width: 10 })).toEqual({
      mode: "split",
      listWidth: 320,
      gap: 0,
      onFold: false,
    });
    expect(splitLayout(500, { x: 240, width: 10 })).toEqual({ mode: "single" });
  });

  it("advances to the next conversation, then the previous, then none", () => {
    expect(nextAfter(["a", "b", "c"], "b")).toBe("c");
    expect(nextAfter(["a", "b", "c"], "c")).toBe("b");
    expect(nextAfter(["a"], "a")).toBeNull();
    expect(nextAfter(["a", "b"], "z")).toBeNull();
  });

  it("keeps overlays off the rail and on one side of the fold", () => {
    expect(overlayFrame(393, { left: 84, right: 0 }, null)).toEqual({ left: 84, right: 0 });
    expect(overlayFrame(680, { left: 0, right: 0 }, { x: 334, width: 12 })).toEqual({ left: 346, right: 0 });
  });
});
