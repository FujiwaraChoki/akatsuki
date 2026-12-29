// The demo build (metro.demo.js) swaps modules and answers Convex functions by name. Both lists have to follow the app.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { mutations, queries } from "@akatsuki/demo";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const { demoModule } = createRequire(import.meta.url)("../metro.demo.js") as {
  demoModule(from: string, name: string): string | null;
};

const sources = ["app", "app-focus", "app-page", "ui-focus", "ui-page", "src"]
  .filter((dir) => existsSync(join(ROOT, dir)))
  .flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => join(ROOT, dir, f)),
  )
  .filter((f) => !f.includes(join("src", "demo")));

/** Names a module exports, declared or re-exported (`export *` of packages does not occur in these files). */
const exportsOf = (file: string) => {
  const code = readFileSync(file, "utf8");
  const declared = [...code.matchAll(/^export (?:async )?(?:function\*?|const|class|let) (\w+)/gm)].map(
    (m) => m[1]!,
  );
  const listed = [...code.matchAll(/^export \{([^}]*)\}/gm)].flatMap((m) =>
    m[1]!.split(",").map((n) => n.trim().split(" as ").at(-1)!),
  );
  return [...declared, ...listed].filter(Boolean);
};

describe("the demo build", () => {
  it("answers every Convex function the app calls", () => {
    const missing = new Set<string>();
    for (const file of sources) {
      const code = readFileSync(file, "utf8");
      const imported = /import \{([^}]*)\} from "@akatsuki\/convex"/.exec(code)?.[1] ?? "";
      const alias = /\bapi(?: as (\w+))?/.exec(imported);
      if (!alias) continue;
      const name = alias[1] ?? "api";
      for (const [, path] of code.matchAll(new RegExp(`(?<![\\w./])${name}\\.((?:\\w+\\.)+\\w+)`, "g"))) {
        const parts = path!.split(".");
        const fn = `${parts.slice(0, -1).join("/")}:${parts.at(-1)}`;
        if (!(fn in queries) && !(fn in mutations)) missing.add(`${fn} (${relative(ROOT, file)})`);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it.each(["env", "lib/clients", "lib/auth", "lib/secure", "lib/recordingFile", "lib/db", "lib/push"])(
    "replaces %s with a module that has the same exports",
    (name) => {
      const from = join(ROOT, "app", "index.tsx");
      const target = demoModule(from, `../src/${name}`);
      expect(target).toBeTruthy();
      expect(exportsOf(target!)).toEqual(expect.arrayContaining(exportsOf(join(ROOT, "src", `${name}.ts`))));
    },
  );

  it("leaves everything else alone, its own files included", () => {
    expect(demoModule(join(ROOT, "app", "index.tsx"), "../src/lib/errors")).toBeNull();
    expect(demoModule(join(ROOT, "app", "index.tsx"), "react-native")).toBeNull();
    expect(demoModule(join(ROOT, "src", "demo", "linking.ts"), "expo-linking")).toBeNull();
  });
});
