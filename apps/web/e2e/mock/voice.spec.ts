// Use Chromium's synthetic audio input and real MediaRecorder. The mock backend handles transcription.
import { expect, test } from "@playwright/test";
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

test("Write with AI on the quick bar opens the prompt ready for typing or dictation", async ({ page }) => {
  await page.getByRole("option").first().click();
  const respond = page.getByRole("group", { name: "Respond" });
  await respond.getByRole("button", { name: "Write with AI" }).click();
  const reply = respond.getByRole("dialog", { name: "Reply" });
  const prompt = reply.getByRole("textbox", { name: "Write with AI" });
  await expect(reply.getByRole("button", { name: "Dictate prompt" })).toBeInViewport({ ratio: 1 });
  await expect(prompt).toBeFocused();
  expect((await reply.boundingBox())!.height).toBeLessThan(200);
  await page.keyboard.type("Confirm Monday");
  await expect(prompt).toHaveValue("Confirm Monday");
  await expect(reply.getByLabel("Message", { exact: true })).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(reply.getByLabel("Message", { exact: true })).toBeFocused();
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
  await expect(dialog.getByRole("button", { name: /^Send(?! later)/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(prompt).toHaveCount(0);
  await toggle.click();
  await expect(prompt).toHaveValue("Reply with");
  await mic.click();
  await expect(stop).toBeVisible();
  // Wait for a real chunk from Chromium's synthetic device before stopping.
  await page.waitForTimeout(350);
  await stop.click();
  await expect(prompt).toHaveValue(
    "Reply with Thanks for sending this over. I will take a look tomorrow morning.",
  );
  await expect(prompt).toBeFocused();
  await expect(body).toHaveValue("My original draft");
  await prompt.press("End");
  await prompt.pressSequentially(" Politely decline.");
  await dialog.getByRole("button", { name: "Write", exact: true }).click();
  await expect(body).toHaveValue(/Thanks for thinking of me/);
  await expect(prompt).toHaveCount(0);
  await dialog.getByRole("button", { name: "Undo AI change" }).click();
  await expect(body).toHaveValue("My original draft");
});
