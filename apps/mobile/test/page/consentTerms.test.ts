import { expect, it } from "vitest";
import { termsFor } from "../../ui-page/logic/consentTerms";

it("says before consent that dictated sound goes to OpenAI and how long it is kept", () => {
  expect(termsFor({ kind: "akatsuki" })).toMatch(/not stored\. What you dictate goes to OpenAI.*30 days\./);
  expect(termsFor({ kind: "anthropic" })).not.toContain("OpenAI");
});
