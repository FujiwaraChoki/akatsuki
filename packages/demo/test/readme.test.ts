// The README is what the people building on the demo work from: what it names has to exist.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createDemoStore, DEFAULT_PARAMS, DEMO_OTP, queries, SHOWCASE_NOW } from "../src/index.ts";

it("names conversations that exist", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const section = readme.slice(readme.indexOf("## Notable"), readme.indexOf("## AI"));
  const ids = [...section.matchAll(/`([a-z]+(?:-[a-z0-9]+)+)`/g)]
    .map((m) => m[1]!)
    .filter((id) => !id.startsWith("send-"));
  expect(ids.length).toBeGreaterThan(25);
  const store = createDemoStore(DEFAULT_PARAMS, { now: () => SHOWCASE_NOW });
  expect(ids.filter((id) => !store.thread(id))).toEqual([]);
  const sends = JSON.stringify(queries["sends:list"](store, {} as never));
  for (const [, id] of section.matchAll(/`(send-[a-z-]+)`/g)) expect(sends).toContain(id);
  expect(readme).toContain(DEMO_OTP);
});
