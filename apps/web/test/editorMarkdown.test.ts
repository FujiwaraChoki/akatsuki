import { markdownToHtml } from "@akatsuki/mail-model";
import { describe, expect, it } from "vitest";
import fixtures from "../../../packages/mail-model/fixtures/markdown.json";
import { htmlToMarkdown, parseMarkdown, serializeMarkdown } from "../src/compose/editorMarkdown.ts";

describe("the rich editor and the outgoing message", () => {
  it.each(fixtures.cases)("round trip $name", ({ md, html }) => {
    expect(markdownToHtml(serializeMarkdown(parseMarkdown(md)))).toBe(html);
  });

  it("adopts supported formatting without importing remote images or executable links", () => {
    const html =
      '<h2>Title</h2><p><strong>Hi</strong> <a href="https://example.org/">Mia</a><img src="https://example.org/tracker"><a href="javascript:alert(1)">!</a></p><script>bad()</script>';
    expect(htmlToMarkdown(html)).toBe("## Title\n\n**Hi** [Mia](https://example.org/)!");
  });

  it("keeps trailing spaces outside emphasis", () => {
    expect(htmlToMarkdown("<p><b>one </b>two</p>")).toBe("**one** two");
  });
});
