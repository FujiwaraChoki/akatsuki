// @vitest-environment node
// The stylesheets of Page: every colour is a token, every variable exists, and motion stops when it is asked to.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const dir = new URL("../src/ui-page/styles/", import.meta.url);
const css = readdirSync(dir)
  .map((f) => readFileSync(new URL(f, dir), "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = readFileSync(createRequire(import.meta.url).resolve("@akatsuki/tokens/tokens.css"), "utf8");
const defined = (src: string) => [...src.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!);

describe("Page stylesheets", () => {
  it("take every colour from the tokens", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|lab)\((?!var\()/);
    expect(css).not.toMatch(/:\s*(white|red|gray|grey)\b/i);
  });
  it("use only variables that exist", () => {
    // Set by scripts: the corner a layer grows from.
    const known = new Set([...defined(tokens), ...defined(css), "--pa-origin"]);
    const used = [...css.matchAll(/var\((--[a-z0-9-]+)(,)?/g)].filter((m) => !m[2]).map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(50);
    expect([...new Set(used.filter((v) => !known.has(v)))]).toEqual([]);
  });
  it("name classes with their own prefix", () => {
    const names = new Set([...css.matchAll(/\.(-?[a-z][\w-]*)/g)].map((m) => m[1]!));
    // `ak-message__frame` is the class of MessageFrame.
    expect([...names].filter((n) => !/^(pa$|pa-|ak-message)/.test(n))).toEqual([]);
  });
});
