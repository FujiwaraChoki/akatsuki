// Verification codes (codes.ts): the shared fixture, plus the HTML-to-text helper on its own.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { codeShape, findVerificationCode, htmlToText } from "../src/codes.ts";

type Case = {
  name: string;
  subject: string | null;
  text: string | null;
  html: string | null;
  expected: string | null;
};
const fx = JSON.parse(
  readFileSync(new URL("../fixtures/verification-codes.json", import.meta.url), "utf8"),
) as { cases: Case[] };

describe("verification-codes.json", () => {
  it.each(fx.cases.map((c) => [c.name, c] as const))("%s", (_n, c) => {
    expect(findVerificationCode({ subject: c.subject, text: c.text, html: c.html })).toBe(c.expected);
  });
});

describe("codeShape", () => {
  it("accepts code-shaped words", () => {
    expect(codeShape("282543")).toBe("282543");
    expect(codeShape("282-543")).toBe("282543");
    expect(codeShape("G-282543")).toBe("282543");
    expect(codeShape("X7K2QP")).toBe("X7K2QP");
  });
  it("rejects the rest", () => {
    for (const w of ["123", "123456789", "555-1234", "ABCDEF", "abc123", "A-B-C-1", "$1299", "12:30"]) {
      expect(codeShape(w)).toBeNull();
    }
  });
});

describe("htmlToText", () => {
  it("drops head, style, script and comments, keeps cells apart and decodes entities", () => {
    const t = htmlToText(
      "<HEAD><TITLE>x</TITLE></HEAD><Style>a{}</sTyle><td>1</td><td>2</td><!-- c --><b>A</b>&amp;&#66;&#x43;&nbsp;İ<i>z</i>",
    );
    expect(t.replace(/\s+/g, " ").trim()).toBe("1 2 A&BC İz");
  });
});
