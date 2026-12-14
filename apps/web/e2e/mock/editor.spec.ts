import { expect, type Page, test } from "@playwright/test";
import { onboard } from "../onboarding";

async function compose(page: Page) {
  await onboard(page);
  await page.keyboard.press("c");
  const dialog = page.getByRole("dialog", { name: "New message" });
  await dialog.getByLabel("To", { exact: true }).fill("mia@example.com");
  await page.keyboard.press("Enter");
  const body = dialog.getByRole("textbox", { name: "Message" });
  await body.focus();
  return { body, dialog };
}

test("Markdown renders as you type and survives undo send", async ({ page }) => {
  const { body, dialog } = await compose(page);
  await page.keyboard.type("# Hello");
  await expect(body.locator("h1")).toHaveText("Hello");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Try **bold**, _italic_, ~~old~~ and `code`.");
  await expect(body.locator("p")).toHaveText("Try bold, italic, old and code.");
  await expect(body.locator("em")).toHaveText("italic");
  await expect(body.locator("del")).toHaveText("old");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- First");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[Visit](https://example.com)");
  await expect(body.locator("a")).toHaveAttribute("href", "https://example.com");
  await page.keyboard.press("Control+Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Sending…")).toBeVisible();
  await page.keyboard.press("z");
  await expect(body.locator("h1")).toHaveText("Hello");
  await expect(body.locator("strong")).toHaveText("bold");
  await expect(body.locator("code")).toHaveText("code");
  await expect(body.locator("li")).toHaveText(["First", "Second"]);
  await expect(body.locator("a")).toHaveText("Visit");
});

test("the formatting bar acts on the selection and keyboard undo keeps the message", async ({ page }) => {
  const { body, dialog } = await compose(page);
  await page.keyboard.type("Notes");
  await page.keyboard.press("Shift+Home");
  await dialog.getByRole("button", { name: "Formatting options" }).click();
  await dialog.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(body.locator("strong")).toHaveText("Notes");
  await page.keyboard.press("Control+z");
  await expect(body.locator("strong")).toHaveCount(0);
  await expect(body).toHaveText("Notes");
  await dialog.getByLabel("Text style").selectOption("2");
  await expect(body.locator("h2")).toHaveText("Notes");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Read more");
  await page.keyboard.press("Shift+Home");
  await dialog.getByRole("button", { name: "Link", exact: true }).click();
  await dialog.getByLabel("Link address").fill("javascript:alert(1)");
  await expect(dialog.getByRole("button", { name: "Apply" })).toBeDisabled();
  await dialog.getByLabel("Link address").fill("https://example.com/");
  await page.keyboard.press("Enter");
  await expect(body.locator("a")).toHaveText("Read more");
  await expect(body).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await dialog.getByRole("button", { name: "Remove link" }).click();
  await expect(body.locator("a")).toHaveCount(0);
  await expect(body.locator("p")).toHaveText("Read more");
});

test("pasting Markdown creates editable blocks and typing a code fence preserves literal text", async ({
  page,
}) => {
  const { body } = await compose(page);
  await body.evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "## Plan\n\n> **Tomorrow**\n\n1. First\n2. Next\n\nDone");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(body.locator("h2")).toHaveText("Plan");
  await expect(body.locator("blockquote strong")).toHaveText("Tomorrow");
  await expect(body.locator("ol li")).toHaveText(["First", "Next"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("```");
  await page.keyboard.press("Enter");
  await page.keyboard.type("**literal**");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```");
  await page.keyboard.press("Enter");
  await page.keyboard.type("After");
  await expect(body.locator("pre code")).toHaveText("**literal**");
  await expect(body.locator("p").last()).toHaveText("After");
});

test("pasted rich text keeps safe formatting and omits remote content", async ({ page }) => {
  const { body } = await compose(page);
  await body.evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      "text/html",
      '<p><b>Hi</b> <a href="javascript:alert(1)">there</a><img src="https://example.org/tracker"></p>',
    );
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(body.locator("strong")).toHaveText("Hi");
  await expect(body.locator("a, img")).toHaveCount(0);
  await expect(body).toHaveText("Hi there");
});
