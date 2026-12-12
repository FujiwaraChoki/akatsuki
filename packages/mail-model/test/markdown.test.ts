// Composer markdown (D-141): fixtures/markdown.json, shared with crates/core::model::markdown.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { markdownToHtml } from "../src/index.ts";

interface Fx {
  cases: { name: string; md: string; html: string }[];
}
const fx = JSON.parse(readFileSync(new URL("../fixtures/markdown.json", import.meta.url), "utf8")) as Fx;

describe("markdown.json", () => {
  it("has the cases", () => expect(fx.cases.length).toBeGreaterThanOrEqual(40));
  it.each(fx.cases.map((c) => [c.name, c] as const))("%s", (_n, c) => {
    expect(markdownToHtml(c.md)).toBe(c.html);
  });
  it("preserves excess quote markers as text without exhausting the call stack", () => {
    const html = markdownToHtml(`${">".repeat(15_000)} hello`);
    expect(html).toBe(
      `${"<blockquote>".repeat(32)}<p>${"&gt;".repeat(15_000 - 32)} hello</p>${"</blockquote>".repeat(32)}`,
    );
  });
  it("never emits a script or an unsafe link", () => {
    const html = markdownToHtml("[x](javascript:alert(1)) <script>alert(1)</script> [y](JaVaScRiPt:1)");
    expect(html).not.toMatch(/<script|href="javascript/i);
  });
});
