import type { Scope } from "@akatsuki/shortcuts";
import { describe, expect, it } from "vitest";
import { createMobileMatcher, toKeyEventLike } from "../src/vm/keyboard.ts";

describe("hardware keyboard focus", () => {
  it("lets Search own input above a result list and an open reading pane", () => {
    const shortcuts = createMobileMatcher("mac", "superhuman");
    const split = new Set<Scope>(["global", "search", "list", "thread"]);
    for (const event of [
      { key: "KeyE" },
      { key: "KeyJ" },
      { key: "Digit3", shiftKey: true },
      { key: "KeyA", metaKey: true },
      { key: "Tab" },
    ]) {
      expect(shortcuts.handle(toKeyEventLike(event), split, true).kind).toBe("none");
    }
    expect(shortcuts.handle(toKeyEventLike({ key: "Enter" }), split, true)).toEqual({
      kind: "match",
      id: "search.submit",
    });
    expect(shortcuts.handle(toKeyEventLike({ key: "Escape" }), split, true)).toEqual({
      kind: "match",
      id: "search.close",
    });
    expect(shortcuts.handle(toKeyEventLike({ key: "KeyE" }), split, false)).toEqual({
      kind: "match",
      id: "thread.archive",
    });
  });

  it("protects ordinary text fields and clears pending navigation when typing starts", () => {
    const shortcuts = createMobileMatcher("mac", "gmail");
    const settings = new Set<Scope>(["global", "list"]);
    expect(shortcuts.handle(toKeyEventLike({ key: "KeyG" }), settings).kind).toBe("pending");
    for (const key of ["KeyC", "KeyO", "KeyZ", "Slash", "KeyG"]) {
      expect(shortcuts.handle(toKeyEventLike({ key }), settings, true).kind).toBe("none");
    }
    expect(shortcuts.handle(toKeyEventLike({ key: "KeyI" }), settings).kind).toBe("none");
  });

  it("preserves editor commands and gives the palette priority over the screen below it", () => {
    const shortcuts = createMobileMatcher("mac", "superhuman");
    const editor = new Set<Scope>(["global", "compose"]);
    const send = toKeyEventLike({ key: "Enter", metaKey: true });
    expect(shortcuts.handle(send, editor, true)).toEqual({ kind: "match", id: "compose.send" });
    const palette = new Set<Scope>([...editor, "palette"]);
    expect(shortcuts.handle(send, palette, true).kind).toBe("none");
    for (const [key, id] of [
      ["ArrowDown", "palette.next"],
      ["ArrowUp", "palette.prev"],
      ["Escape", "palette.close"],
    ] as const) {
      expect(shortcuts.handle(toKeyEventLike({ key }), palette, true)).toEqual({ kind: "match", id });
    }
  });
});
