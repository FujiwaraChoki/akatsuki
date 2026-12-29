// @vitest-environment node
// What the built app loads, for every value of VITE_AKATSUKI_UI. This was broken once and only in the build: the
// minifier folded the imports of src/ui.ts into one expression, so only one interface got its stylesheet.
import { fileURLToPath } from "node:url";
import { build, type Rolldown } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const UIS = ["current", "focus", "page"] as const;
type Ui = (typeof UIS)[number];
/** A class that only this interface has. */
const OWN: Record<Ui, RegExp> = {
  current: /\.ak-shell\b/,
  focus: /\.fo-stage\b/,
  page: /\.pa-conversation\b|\.pa-page\b|\.pa-date\b/,
};

type Output = Rolldown.OutputChunk | Rolldown.OutputAsset;

async function made(mode: "production" | "mock", ui: Ui): Promise<Output[]> {
  const before = process.env.VITE_AKATSUKI_UI;
  process.env.VITE_AKATSUKI_UI = ui;
  try {
    const result = await build({
      root,
      mode,
      logLevel: "silent",
      // No env file is read: the test must not depend on what is on this machine, nor see it.
      envDir: false,
      build: { write: false, sourcemap: false, reportCompressedSize: false },
    });
    return (Array.isArray(result) ? result : [result as Rolldown.RolldownOutput]).flatMap((r) => r.output);
  } finally {
    if (before === undefined) delete process.env.VITE_AKATSUKI_UI;
    else process.env.VITE_AKATSUKI_UI = before;
  }
}

const text = (files: Output[], name: string) => {
  const f = files.find((x) => x.fileName === name);
  if (!f) throw new Error(`${name} is not in the build`);
  return f.type === "chunk" ? f.code : String(f.source);
};
const chunkOf = (files: Output[], ui: Ui) =>
  files.find(
    (f): f is Rolldown.OutputChunk =>
      f.type === "chunk" && !!f.facadeModuleId?.endsWith(`/src/ui-${ui}/index.tsx`),
  );

describe.each(UIS)("a production build with VITE_AKATSUKI_UI=%s", (ui) => {
  let files: Output[];
  beforeAll(async () => {
    files = await made("production", ui);
  }, 120_000);

  it("links its own stylesheet in the page, and no other interface's", () => {
    const html = text(files, "index.html");
    const css = [...html.matchAll(/<link rel="stylesheet"[^>]*href="\/([^"]+)"/g)]
      .map((m) => text(files, m[1]!))
      .join("\n");
    for (const other of UIS) {
      if (other === ui) expect(css).toMatch(OWN[other]);
      else expect(css).not.toMatch(OWN[other]);
    }
  });
  it("carries this interface only", () => {
    expect(UIS.filter((x) => chunkOf(files, x))).toEqual([ui]);
  });
  it("contains nothing of the demo", () => {
    const modules = files.flatMap((f) => (f.type === "chunk" ? f.moduleIds : []));
    expect(modules.length).toBeGreaterThan(100);
    expect(modules.filter((m) => /\/packages\/demo\/|\/backend\/mock\//.test(m))).toEqual([]);
    const all = files.map((f) =>
      f.type === "chunk" ? f.code : f.fileName.endsWith(".js") ? String(f.source) : "",
    );
    expect(all.filter((code) => /northlight\.example|ravi-portfolio/.test(code))).toEqual([]);
    // Page also leaves out what its sign-in says about the demo.
    if (ui === "page") expect(all.filter((code) => /This is a demo/.test(code))).toEqual([]);
  });
});

describe("a mock build", () => {
  it("loads the right stylesheet with each interface", async () => {
    const files = await made("mock", "focus");
    const entry = files.find((f): f is Rolldown.OutputChunk => f.type === "chunk" && f.isEntry)!;
    // Vite keeps one list of files per page and gives every import the numbers of those it needs.
    const deps = JSON.parse(
      entry.code.match(/__vite__mapDeps=[\s\S]*?\.f\s*=\s*(\[[^\]]*\])/)?.[1] ?? "[]",
    ) as string[];
    expect(deps.length).toBeGreaterThan(0);
    for (const ui of UIS) {
      const chunk = chunkOf(files, ui)!;
      const file = chunk.fileName
        .split("/")
        .at(-1)!
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const call = entry.code.match(
        new RegExp(`import\\([\`"'][^\`"']*${file}[\`"']\\)[^[]{0,80}__vite__mapDeps\\(\\[([\\d,]*)\\]\\)`),
      );
      const css = (call?.[1] ?? "")
        .split(",")
        .filter(Boolean)
        .map((i) => deps[Number(i)]!)
        .filter((f) => f.endsWith(".css"))
        .map((f) => text(files, f.replace(/^\//, "")))
        .join("\n");
      expect(OWN[ui].test(css), `the stylesheet of ${ui}`).toBe(true);
      for (const other of UIS) if (other !== ui) expect(css).not.toMatch(OWN[other]);
    }
  }, 120_000);
});
