import { describe, expect, it } from "vitest";
import { copyCodeLabel, MAX_CODE_CARDS, messageCode, threadCodes } from "../src/vm/codes";

const body = (text: string, textStart: number | null = null) => ({
  html: null,
  text,
  quoted: { htmlStart: null, textStart },
});

describe("verification code cards", () => {
  it("finds the code in a message", () => {
    expect(messageCode("Your sign-in code", body("Your verification code is: 282543"))).toBe("282543");
    expect(messageCode("Lunch?", body("See you at noon."))).toBeNull();
  });

  it("ignores codes in quoted history", () => {
    const visible = "Thanks, that worked.\n";
    const quoted = "> Your verification code is: 282543";
    expect(messageCode("Re: hello", body(visible + quoted, visible.length))).toBeNull();
  });

  it("memoizes per body and subject", () => {
    const b = body("Your verification code is: 111222");
    expect(messageCode("Sign in", b)).toBe("111222");
    expect(messageCode("Sign in", b)).toBe("111222");
    expect(messageCode("Sign in again", b)).toBe("111222");
  });

  it("lists codes newest first, deduped and capped, skipping bodies not loaded", () => {
    const msgs = [
      { id: "a", subject: "Login", body: body("Your login code is 100001") },
      { id: "b", subject: "Login", body: body("Your login code is 100002") },
      { id: "c", subject: "Login", body: body("Your login code is 100002") },
      { id: "d", subject: "Login", body: null },
      { id: "e", subject: "Login", body: body("Your login code is 100003") },
    ];
    expect(threadCodes(msgs)).toEqual([
      { messageId: "e", code: "100003" },
      { messageId: "c", code: "100002" },
      { messageId: "a", code: "100001" },
    ]);
    const many = Array.from({ length: 6 }, (_, i) => ({
      id: `m${i}`,
      subject: "Login",
      body: body(`Your login code is 20000${i}`),
    }));
    expect(threadCodes(many)).toHaveLength(MAX_CODE_CARDS);
  });

  it("spells the code out for screen readers", () => {
    expect(copyCodeLabel("282543")).toBe("Copy verification code 2 8 2 5 4 3");
    expect(copyCodeLabel("KXQ-7R2")).toBe("Copy verification code K X Q - 7 R 2");
  });
});
