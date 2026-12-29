import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SHORTCUTS } from "@akatsuki/shortcuts";
import { expect, it } from "vitest";
import { MOBILE_SHORTCUTS } from "../../src/vm/keyboard";
import { GO_PLACES, KEYS } from "../../ui-page/logic/keys";
import { PLACES } from "../../ui-page/logic/places";

const root = join(import.meta.dirname, "../../ui-page");
const source = (readdirSync(root, { recursive: true }) as string[])
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => readFileSync(join(root, f), "utf8"))
  .join("\n");

it("helps with keys that exist, work on a phone and are answered by a screen", () => {
  for (const { id } of KEYS.flatMap((g) => g.keys)) {
    expect(
      SHORTCUTS.some((s) => s.id === id),
      id,
    ).toBe(true);
    expect(MOBILE_SHORTCUTS.has(id), id).toBe(true);
    const answered =
      id in GO_PLACES || source.includes(`"${id}":`) || new RegExp(`\\b${id}: \\(`).test(source);
    expect(answered, id).toBe(true);
  }
});

it("goes to places the index has", () => {
  for (const place of Object.values(GO_PLACES)) expect(PLACES.map((p) => p.id)).toContain(place);
});
