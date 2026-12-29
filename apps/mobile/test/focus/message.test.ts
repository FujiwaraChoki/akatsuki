// Focus, HTML mail: a message with its own background is a card, any other one keeps the margins of the page.
import { describe, expect, it } from "vitest";
import type { BodyLike, DocOptions } from "../../src/vm/bodyDocument";
import { messageDocument } from "../../ui-focus/logic/message";

const doc = (html: string, dark: boolean) => {
  const body: BodyLike = {
    html,
    text: null,
    quoted: { htmlStart: null, textStart: null },
    attachments: [],
    remoteImageCount: 0,
    trackersRemoved: 0,
  };
  const theme: DocOptions["theme"] = {
    background: dark ? "#0A0A0A" : "#FFFFFF",
    foreground: "#111111",
    muted: "#666666",
    border: "#DDDDDD",
    accent: "#800000",
    paper: "#FFFFFF",
    paperText: "#171717",
    dark,
  };
  return messageDocument("m1", body, {
    theme,
    imageOrigin: "https://sync.example.com",
    showImages: false,
    bottom: 90,
  });
};

describe("an HTML message", () => {
  it("is not framed twice when it brings its own background", () => {
    for (const dark of [true, false])
      expect(doc('<table style="background-color:#f4efe6"><tr><td>Hi</td></tr></table>', dark)).toContain(
        "border-radius:16px;padding:0px",
      );
  });
  it("keeps the margins of the page, and gets a card only in the dark", () => {
    expect(doc("<h1>Hi</h1>", false)).toContain("padding:0 24px 90px");
    expect(doc("<h1>Hi</h1>", false)).not.toContain("border-radius:16px");
    expect(doc("<h1>Hi</h1>", true)).toContain("border-radius:16px;padding:16px");
  });
  it("keeps the content policy", () => {
    expect(doc("<h1>Hi</h1>", true)).toContain("default-src &#39;none&#39;");
  });
});
