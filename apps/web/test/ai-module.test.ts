// The AI layer is its own chunk. When it cannot be downloaded the app says so instead of loading for ever, and it
// recovers by itself.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let broken = true;
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.doMock("@akatsuki/prompts", () => {
    if (broken) throw new Error("Failed to fetch dynamically imported module");
    return { promptVersion: () => 1 };
  });
  vi.doMock("@akatsuki/ai", () => ({}));
});
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock("@akatsuki/prompts");
  vi.doUnmock("@akatsuki/ai");
});

it("reports a failed download and tries again by itself", async () => {
  const { aiModule, aiModuleFailed, loadAi } = await import("../src/ai/module.ts");
  expect(aiModuleFailed()).toBe(false);
  await expect(loadAi()).rejects.toThrow();
  expect(aiModuleFailed()).toBe(true);
  broken = false;
  await vi.advanceTimersByTimeAsync(3_000);
  vi.useRealTimers();
  await vi.waitFor(() => expect(aiModule()).not.toBeNull());
  expect(aiModuleFailed()).toBe(false);
});
