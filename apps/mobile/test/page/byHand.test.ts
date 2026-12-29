import { beforeEach, expect, it, vi } from "vitest";

const showToast = vi.fn();
vi.mock("../../src/state/toasts", () => ({ showToast }));
vi.mock("expo-router", () => ({ router: { navigate: vi.fn() } }));
vi.mock("../../src/lib/ai", () => ({}));
vi.mock("../../src/lib/bodies", () => ({}));
vi.mock("../../src/lib/clients", () => ({}));
vi.mock("../../src/lib/memory", () => ({}));
vi.mock("../../src/state/mail", () => ({}));
vi.mock("../../ui-page/logic/state", async () => {
  const { createReplyStore } = await import("@akatsuki/pilot");
  return { replies: createReplyStore(), letters: {} };
});

const { takeWords } = await import("../../ui-page/logic/useWriter");
const { replies } = await import("../../ui-page/logic/state");

beforeEach(() => {
  showToast.mockClear();
  replies.clear();
});

it("without AI what is said to the line is the letter, and it is the person's own", () => {
  takeWords("t", "yes to both days");
  expect(replies.get("t")).toMatchObject({ text: "Yes to both days", author: "you" });
  expect(showToast).not.toHaveBeenCalled();
});

it("without AI an order about a letter is never written into it", () => {
  takeWords("t", "yes");
  takeWords("t", "make it warmer");
  expect(replies.get("t").text).toBe("Yes");
  expect(showToast).toHaveBeenCalledOnce();
});
