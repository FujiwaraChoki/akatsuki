// @vitest-environment node
// The reader's reply box is pinned to the foot of the reading pane (SPEC §3.1.5). Its place comes from `margin-top:
// auto` and its own padding inside a column that fills the pane, so three things must hold in the stylesheets: no
// more specific rule resets that margin or padding (a `fieldset.` reset once did, and the box sat under the
// message), the pane stays a flex column wherever it is shown, and the thread fills it without `min-height: 100%`
// (which overflows the pane by the back bar's height on narrow screens). e2e/mock/reply-box.spec.ts measures it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = ["app.css", "features.css", "home.css"]
  .map((f) => readFileSync(new URL(`../src/styles/${f}`, import.meta.url), "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)].map((m) => ({
  selectors: m[1]!.split(",").map((s) => s.trim()),
  body: m[2]!,
}));
const declared = (selector: string) =>
  rules.filter((r) => r.selectors.includes(selector)).map((r) => r.body.replace(/\s+/g, " "));

describe("the reader's reply box", () => {
  it("is sticky on the pane's bottom edge, pushed down by an auto margin, with its own inset", () => {
    const [box, ...others] = declared(".ak-thread__reply").filter((b) => /position: sticky/.test(b));
    expect(others).toEqual([]);
    expect(box).toMatch(/bottom: 0;/);
    expect(box).toMatch(/margin: auto /);
    expect(box).toMatch(/padding: [^;]*var\(--ak-reply-inset\);/);
    expect(css).toMatch(/--ak-reply-inset: calc\([^;]*env\(safe-area-inset-bottom, 0px\)\);/);
  });
  it("is not reset by a more specific selector", () => {
    const stronger = rules.filter(
      (r) =>
        r.selectors.some((s) => /\.ak-thread__reply$/.test(s) && s !== ".ak-thread__reply") &&
        /(^|[;\s])(margin|padding)(-[a-z]+)?:/.test(r.body),
    );
    expect(stronger.map((r) => r.selectors.join(", "))).toEqual([]);
  });
  it("lives in a pane that is a flex column wherever it is shown, with a thread that fills it", () => {
    const pane = rules.filter((r) => r.selectors.some((s) => /\.ak-reading$/.test(s)));
    const displays = pane.flatMap((r) => [...r.body.matchAll(/display:\s*([a-z-]+)/g)].map((m) => m[1]));
    expect(displays).toContain("flex");
    expect(displays.filter((d) => d !== "flex" && d !== "none")).toEqual([]);
    expect(declared(".ak-reading").join(" ")).toMatch(/flex-direction: column;/);
    const thread = declared(".ak-thread").join(" ");
    expect(thread).toMatch(/flex: 1 0 auto;/);
    expect(thread).not.toMatch(/min-height: 100%/);
  });
});
