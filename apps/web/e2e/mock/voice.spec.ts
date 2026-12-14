// Use Chromium's synthetic audio input and real MediaRecorder. The mock backend handles transcription.
import { expect, type Locator, test } from "@playwright/test";
import { onboard } from "../onboarding";

test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

test.beforeEach(async ({ page }) => {
  await onboard(page);
  await page.goto("/settings/ai");
  await page.getByRole("button", { name: "Turn on AI features" }).click();
  await page.getByRole("button", { name: "Use Akatsuki AI" }).click();
  await expect(page.getByText("Akatsuki AI added.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/inbox$/);
});

test("Write a reply opens a single prompt in place, with a manual option", async ({ page }) => {
  await page.getByRole("option").first().click();
  const respond = page.getByRole("group", { name: "Respond" });
  const start = respond.getByRole("button", { name: "Write a reply" });
  await expect(start).toContainText("How should I reply?");
  const idle = (await respond.locator(".ak-replybox").boundingBox())!;
  await start.click();
  const reply = respond.getByRole("dialog", { name: "Reply" });
  const prompt = reply.getByRole("textbox", { name: "Write with AI" });
  const generate = reply.getByRole("button", { name: "Draft reply" });
  const body = reply.getByLabel("Message", { exact: true });
  await expect(reply.getByRole("button", { name: "Dictate prompt" })).toBeInViewport({ ratio: 1 });
  await expect(prompt).toBeFocused();
  await expect(generate).toBeDisabled();
  await expect(body).toBeHidden();
  expect(Math.abs((await reply.boundingBox())!.height - idle.height)).toBeLessThanOrEqual(1);
  await page.keyboard.type("Confirm Monday");
  await expect(prompt).toHaveValue("Confirm Monday");
  await expect(generate).toBeEnabled();
  await reply.getByRole("button", { name: "Write manually" }).click();
  await expect(body).toBeFocused();
  await expect(body).toHaveText("");
  await expect(prompt).toBeHidden();
  await reply.getByRole("button", { name: /^Write with AI/ }).click();
  await expect(prompt).toHaveValue("Confirm Monday");
  await prompt.press("Control+Enter");
  await expect(body).toHaveText(/^Thanks for the update/);
  await expect(body).toBeFocused();
  await expect(reply.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
});

test("typing a reply prompt keeps the reader's place in a long thread", async ({ page }) => {
  await page.getByRole("option").filter({ hasText: "Welcome aboard" }).first().click();
  await expect(page.locator(".ak-thread__messages")).toBeVisible();
  await page.keyboard.press("Shift+X");
  const pane = page.locator(".ak-reading");
  await expect.poll(() => pane.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(200);
  await expect(page.locator(".ak-message__loading")).toHaveCount(0);
  // Let the brief finish expanding above the messages before choosing a reading position.
  await expect(page.locator(".ak-sum__text:not([data-streaming])")).toBeVisible();
  await pane.evaluate((el) => {
    el.scrollTop = 100;
  });
  await page.getByRole("button", { name: "Write a reply" }).click();
  const prompt = page.getByRole("textbox", { name: "Write with AI" });
  await expect(prompt).toBeFocused();
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(100);
  await page.keyboard.type("Confirm Monday");
  await expect(prompt).toHaveValue("Confirm Monday");
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(100);
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("Ask about the agenda.");
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(100);
});

async function finishDictation(stop: Locator) {
  await expect(stop).toBeVisible();
  // Wait for a real chunk from Chromium's synthetic device before stopping.
  await stop.page().waitForTimeout(350);
  await stop.click();
}

test("the idle microphone dictates an editable reply prompt on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("option").first().click();
  const respond = page.getByRole("group", { name: "Respond" });
  const bar = respond.locator(".ak-replybox");
  await expect(bar).toBeInViewport({ ratio: 1 });
  expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await respond.getByRole("button", { name: "Dictate prompt" }).click();
  const reply = page.getByRole("dialog", { name: "Reply", exact: true });
  const prompt = reply.getByRole("textbox", { name: "Write with AI" });
  await finishDictation(reply.getByRole("button", { name: "Stop dictation" }));
  await expect(prompt).toHaveValue("Thanks for sending this over. I will take a look tomorrow morning.");
  await expect(prompt).toBeFocused();
  await prompt.press("End");
  await prompt.pressSequentially(" Politely decline.");
  await reply.getByRole("button", { name: "Draft reply" }).click();
  const body = reply.getByLabel("Message", { exact: true });
  await expect(body).toHaveText(/^Thanks for thinking of me/);
  await expect(body).toBeFocused();
  await expect(prompt).toBeHidden();
  await reply.getByRole("button", { name: "Undo AI change" }).click();
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue(/tomorrow morning\. Politely decline\.$/);
});

test("Dictation fills an editable AI prompt and only Write changes the message", async ({ page }) => {
  await page.keyboard.press("c");
  const dialog = page.getByRole("dialog", { name: "New message" });
  const body = dialog.getByLabel("Message", { exact: true });
  await body.fill("My original draft");
  const toggle = dialog.getByRole("button", { name: /^Write with AI/ });
  await toggle.click();
  const prompt = dialog.getByRole("textbox", { name: "Write with AI" });
  const mic = dialog.getByRole("button", { name: "Dictate prompt" });
  const stop = dialog.getByRole("button", { name: "Stop dictation" });
  await expect(prompt).toBeFocused();
  await expect(dialog.getByText(/not stored/i)).toHaveCount(0);
  await prompt.fill("Reply with");
  await mic.click();
  await expect(stop).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Write", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /^Send/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(prompt).toHaveCount(0);
  await toggle.click();
  await expect(prompt).toHaveValue("Reply with");
  await mic.click();
  await finishDictation(stop);
  await expect(prompt).toHaveValue(
    "Reply with Thanks for sending this over. I will take a look tomorrow morning.",
  );
  await expect(prompt).toBeFocused();
  await expect(body).toHaveText("My original draft");
  await prompt.press("End");
  await prompt.pressSequentially(" Politely decline.");
  await dialog.getByRole("button", { name: "Write", exact: true }).click();
  await expect(body).toHaveText(/Thanks for thinking of me/);
  await expect(prompt).toHaveCount(0);
  await dialog.getByRole("button", { name: "Undo AI change" }).click();
  await expect(body).toHaveText("My original draft");
});
