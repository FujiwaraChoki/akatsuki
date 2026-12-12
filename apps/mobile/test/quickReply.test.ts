import { errorBody, WireError } from "@akatsuki/wire/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendQuickReply } from "../src/lib/quickReply.ts";
import type { MailState } from "../src/state/mail.tsx";
import type { Toast } from "../src/state/toasts.ts";

const { send, cancel, showToast, push, watchQuery, kvSet, kvDelete, success } = vi.hoisted(() => ({
  send: vi.fn(),
  watchQuery: vi.fn(),
  kvSet: vi.fn(async () => {}),
  kvDelete: vi.fn(async () => {}),
  success: vi.fn(),
  cancel: vi.fn(),
  showToast: vi.fn<(t: Toast) => void>(),
  push: vi.fn(),
}));
vi.mock("expo-router", () => ({ router: { push } }));
vi.mock("../src/lib/device", () => ({ getDeviceId: async () => "phone" }));
vi.mock("../src/lib/ids", () => ({ newClientId: () => "id" }));
vi.mock("../src/lib/db", () => ({ kvSet, kvDelete }));
vi.mock("../src/lib/haptics", () => ({ tick() {}, warning() {}, success }));
vi.mock("../src/state/toasts", () => ({ showToast, dismissToast() {} }));
vi.mock("../src/lib/clients", () => ({
  requireWorker: () => ({ send }),
  convex: {
    mutation: cancel,
    watchQuery,
    query: async () => ({
      account: { _id: "account", email: "me@example.com" },
      thread: { subject: "Plans" },
      messages: [
        {
          _id: "message",
          accountId: "account",
          from: { email: "ana@example.com" },
          replyTo: [],
          to: [{ email: "me@example.com" }],
        },
      ],
    }),
  },
}));

const mail = {
  identities: [],
  selfEmails: new Set(["me@example.com"]),
  timeZone: "UTC",
} as unknown as MailState;
const toast = () => showToast.mock.calls.at(-1)?.[0];

describe("Home quick replies", () => {
  beforeEach(() => vi.resetAllMocks());

  it.each(["sent", "failed", "unknown", "cancelled"] as const)(
    "waits for a %s result after queueing",
    async (outcome) => {
      let status: "due" | typeof outcome = "due";
      let notify = () => {};
      const stop = vi.fn();
      watchQuery.mockReturnValueOnce({
        localQueryResult: () => status,
        onUpdate(cb: () => void) {
          notify = cb;
          return stop;
        },
      });
      send.mockResolvedValueOnce({ state: "due", sendAt: Date.now() });
      const settled = vi.fn();
      const reply = sendQuickReply("thread", "Sounds good", mail);
      void reply.then(settled);
      await vi.waitFor(() => expect(toast()?.text).toBe("Queued for sending"));
      expect(watchQuery).toHaveBeenCalledWith(expect.anything(), { clientSendId: "id" });
      expect(settled).not.toHaveBeenCalled();
      expect(success).not.toHaveBeenCalled();
      expect(kvDelete).not.toHaveBeenCalled();
      expect(kvSet).toHaveBeenCalledWith("compose:id", expect.objectContaining({ text: "Sounds good" }));
      status = outcome;
      notify();
      expect(await reply).toBe(outcome);
      expect(stop).toHaveBeenCalledTimes(1);
      expect(toast()?.text === "Sent").toBe(outcome === "sent");
      expect(success).toHaveBeenCalledTimes(outcome === "sent" ? 1 : 0);
      expect(kvDelete).toHaveBeenCalledTimes(outcome === "sent" ? 1 : 0);
      expect(push).toHaveBeenCalledTimes(outcome === "cancelled" ? 1 : 0);
    },
  );

  it.each([new Error("offline"), new WireError(errorBody("internal").error, 502)])(
    "keeps the draft and reports unconfirmed delivery on a lost response or server error",
    async (err) => {
      send.mockRejectedValueOnce(err);
      expect(await sendQuickReply("thread", "Sounds good", mail)).toBe("unknown");
      expect(toast()?.tone).toBe("error");
      expect(toast()?.text).toMatch(/unconfirmed.*Check Sent/);
      expect(toast()?.text).not.toContain("Not sent");
      expect(kvDelete).not.toHaveBeenCalled();
      expect(success).not.toHaveBeenCalled();
      expect(toast()?.actions?.[0]?.label).toBe("Open draft");
      toast()!.actions![0]!.run();
      expect(push).toHaveBeenCalledWith({ pathname: "/compose", params: { restore: "id" } });
      expect(send).toHaveBeenCalledOnce();
    },
  );

  it("preserves the draft on explicit worker rejection", async () => {
    send.mockRejectedValueOnce(new WireError(errorBody("invalid_argument").error, 400));
    expect(await sendQuickReply("thread", "Sounds good", mail)).toBe("failed");
    expect(toast()?.text).toContain("Not sent");
    expect(toast()?.actions?.[0]?.label).toBe("Open draft");
    expect(kvDelete).not.toHaveBeenCalled();
  });

  it("reopens the draft exactly once when Undo wins a race with a lost response", async () => {
    const worker = Promise.withResolvers<never>();
    const undo = Promise.withResolvers<{ result: "cancelled" }>();
    send.mockReturnValueOnce(worker.promise);
    cancel.mockReturnValueOnce(undo.promise);
    const reply = sendQuickReply("thread", "Sounds good", mail);
    await vi.waitFor(() => expect(toast()?.actions?.[0]?.label).toBe("Undo"));
    toast()!.actions![0]!.run();
    worker.reject(new Error("offline"));
    await Promise.resolve();
    undo.resolve({ result: "cancelled" });
    expect(await reply).toBe("cancelled");
    expect(toast()?.text).toContain("Not sent");
    expect(push).toHaveBeenCalledTimes(1);
    expect(kvDelete).not.toHaveBeenCalled();
  });

  it("does not resolve a late undo as a reply until the provider confirms", async () => {
    const worker = Promise.withResolvers<{ state: "due"; sendAt: number }>();
    send.mockReturnValueOnce(worker.promise);
    cancel.mockResolvedValueOnce({ result: "too_late" });
    watchQuery.mockReturnValueOnce({ localQueryResult: () => "sent", onUpdate: () => vi.fn() });
    const settled = vi.fn();
    const reply = sendQuickReply("thread", "Sounds good", mail);
    void reply.then(settled);
    await vi.waitFor(() => expect(toast()?.actions?.[0]?.label).toBe("Undo"));
    toast()!.actions![0]!.run();
    await vi.waitFor(() => expect(toast()?.text).toBe("Too late to undo. Check Sent for confirmation."));
    expect(settled).not.toHaveBeenCalled();
    expect(kvDelete).not.toHaveBeenCalled();
    worker.resolve({ state: "due", sendAt: Date.now() });
    expect(await reply).toBe("sent");
    expect(push).not.toHaveBeenCalled();
    expect(success).toHaveBeenCalledOnce();
  });

  it("uses a worker cancellation even if the Undo response is still in flight", async () => {
    const worker = Promise.withResolvers<{ state: "cancelled"; sendAt: number }>();
    const undo = Promise.withResolvers<{ result: "cancelled" }>();
    send.mockReturnValueOnce(worker.promise);
    cancel.mockReturnValueOnce(undo.promise);
    const reply = sendQuickReply("thread", "Sounds good", mail);
    await vi.waitFor(() => expect(toast()?.actions?.[0]?.label).toBe("Undo"));
    toast()!.actions![0]!.run();
    worker.resolve({ state: "cancelled", sendAt: Date.now() });
    expect(await reply).toBe("cancelled");
    undo.resolve({ result: "cancelled" });
    await Promise.resolve();
    expect(watchQuery).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledOnce();
    expect(kvDelete).not.toHaveBeenCalled();
  });

  it("keeps a draft if the live confirmation query cannot be read", async () => {
    send.mockResolvedValueOnce({ state: "due", sendAt: Date.now() });
    watchQuery.mockImplementationOnce(() => {
      throw new Error("disconnected");
    });
    expect(await sendQuickReply("thread", "Sounds good", mail)).toBe("unknown");
    expect(kvDelete).not.toHaveBeenCalled();
    expect(toast()?.text).toContain("Check Sent");
  });
});
