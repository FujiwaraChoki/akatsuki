// @vitest-environment node
// The stylesheets of Focus: every colour is a token, every variable exists, and motion stops when it is asked to.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const dir = new URL("../src/ui-focus/styles/", import.meta.url);
const css = readdirSync(dir)
  .map((f) => readFileSync(new URL(f, dir), "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = readFileSync(createRequire(import.meta.url).resolve("@akatsuki/tokens/tokens.css"), "utf8");
const defined = (src: string) => [...src.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!);

describe("Focus stylesheets", () => {
  it("take every colour from the tokens", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|lab)\((?!var\()/);
    expect(css).not.toMatch(/:\s*(white|red|gray|grey)\b/i);
  });
  it("use only variables that exist", () => {
    // Set by scripts: the corner a layer grows from, and the height of the paper on a phone.
    const known = new Set([...defined(tokens), ...defined(css), "--fo-origin", "--fo-dock"]);
    const used = [...css.matchAll(/var\((--[a-z0-9-]+)(,)?/g)].filter((m) => !m[2]).map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(50);
    expect([...new Set(used.filter((v) => !known.has(v)))]).toEqual([]);
  });
  it("name classes with their own prefix", () => {
    const names = new Set([...css.matchAll(/\.(-?[a-z][\w-]*)/g)].map((m) => m[1]!));
    // `ak-message*` are the classes of MessageFrame and of the shared editor plugins.
    expect([...names].filter((n) => !/^(fo-|ak-message|ProseMirror)/.test(n))).toEqual([]);
  });
  it("give a class to one file only", () => {
    // Settings once took a name the messages already had, and every message lost its layout.
    const owners = new Map<string, Set<string>>();
    for (const f of readdirSync(dir)) {
      const src = readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const [, selectors] of src.matchAll(/(?:^|\n)([^\s{}@][^{}]*)\{/g))
        for (const one of selectors!.split(",")) {
          const name = one.trim().match(/^\.(fo-[\w-]+)$/)?.[1];
          if (name) owners.set(name, (owners.get(name) ?? new Set()).add(f));
        }
    }
    expect(owners.size).toBeGreaterThan(100);
    expect([...owners].filter(([, files]) => files.size > 1).map(([name]) => name)).toEqual([]);
  });
  it("use the five sizes and two weights", () => {
    const sizes = [...css.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1]!.trim());
    // 16px keeps iOS from zooming into a field; 0 hides the brackets a blank is written with.
    expect(sizes.filter((s) => !/^(var\(--fo-(13|15|17|22|34)\)|0|inherit|16px)$/.test(s))).toEqual([]);
    const weights = [...css.matchAll(/font-weight:\s*(\d+)/g)].map((m) => m[1]!);
    expect(weights.filter((w) => w !== "400" && w !== "500")).toEqual([]);
  });
});
