import { describe, expect, it, vi } from "vitest";
import { waitForSendOutcome } from "../src/send.ts";

describe("send confirmation", () => {
  it.each(["sent", "cancelled", "failed", "unknown"] as const)(
    "waits until the exact send is %s",
    async (result) => {
      const stop = vi.fn();
      let notify = () => {};
      let state: "due" | "sending" | typeof result | null = null;
      const outcome = waitForSendOutcome({
        localQueryResult: () => state,
        onUpdate(callback) {
          notify = callback;
          return stop;
        },
      });
      state = "due";
      notify();
      state = "sending";
      notify();
      expect(stop).not.toHaveBeenCalled();
      state = result;
      notify();
      expect(await outcome).toBe(result);
      expect(stop).toHaveBeenCalledTimes(1);
    },
  );
  it("does not infer delivery from a timeout, missing row or query error", async () => {
    const stop = vi.fn();
    for (const read of [
      () => null,
      () => {
        throw new Error("offline");
      },
    ]) {
      expect(await waitForSendOutcome({ localQueryResult: read, onUpdate: () => stop }, 1)).toBe("pending");
    }
    expect(stop).toHaveBeenCalledTimes(2);
  });
});
