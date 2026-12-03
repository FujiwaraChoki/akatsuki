// Home (D-140): fixtures/home.json, shared with crates/core::model::home.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildHome,
  type HomeContext,
  type HomeFacts,
  type HomeReason,
  homeEntry,
  homeRestCategory,
  homeWhy,
} from "../src/index.ts";

interface Fx {
  ctx: { dayStart: number; myEmails: string[]; vips: string[] };
  cases: { name: string; thread: HomeFacts; expected: unknown; rest?: string | null }[];
  build: {
    threads: (HomeFacts & { id: string })[];
    expected: { order: string[]; sections: string[]; rest: Record<string, number> };
  };
}
const fx = JSON.parse(readFileSync(new URL("../fixtures/home.json", import.meta.url), "utf8")) as Fx;
const ctx: HomeContext = {
  dayStart: fx.ctx.dayStart,
  myEmails: new Set(fx.ctx.myEmails),
  vips: new Set(fx.ctx.vips),
};

describe("home.json", () => {
  it("has the cases", () => expect(fx.cases.length).toBeGreaterThanOrEqual(20));
  it.each(fx.cases.map((c) => [c.name, c] as const))("%s", (_n, c) => {
    expect(homeEntry(c.thread, ctx)).toEqual(c.expected);
    if (c.expected === null) expect(homeRestCategory(c.thread, ctx)).toEqual(c.rest ?? null);
  });
  it("builds and orders Home", () => {
    const view = buildHome(fx.build.threads, ctx);
    expect(view.items.map((i) => i.thread.id)).toEqual(fx.build.expected.order);
    expect(view.items.map((i) => i.section)).toEqual(fx.build.expected.sections);
    expect(view.rest).toEqual(fx.build.expected.rest);
  });
});

describe("home.json why", () => {
  const why = (
    fx as unknown as { why: { now: number; cases: { reason: HomeReason; at: number; expected: string }[] } }
  ).why;
  it.each(why.cases.map((c) => [c.expected, c] as const))("%s", (_n, c) => {
    expect(homeWhy(c.reason, c.at, why.now)).toBe(c.expected);
  });
});
