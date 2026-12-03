// The two device-local onboarding steps (D-142), walked the way a person does: Welcome, then the five practice keys.
import { expect, type Page } from "@playwright/test";

// The suite runs with the Desktop Chrome user agent on every host, so the palette key is Ctrl K even on a Mac.
export async function walkIntro(page: Page, opts: { timeout?: number } = {}) {
  await expect(page.getByRole("heading", { name: "Welcome to Akatsuki." })).toBeVisible(opts);
  await page.getByRole("button", { name: /Begin/ }).click();
  await expect(page.getByRole("heading", { name: "Five keys, then you fly." })).toBeVisible();
  for (const k of ["j", "k", "e", "r", "Control+k", "Escape"]) await page.keyboard.press(k);
  await page.getByRole("button", { name: /Continue/ }).click();
}

/** After sign-in: the intro, Gmail, the Ready step, then the inbox (Home is the landing view, D-140). */
export async function connectGmailToInbox(page: Page) {
  await walkIntro(page);
  await page.getByRole("button", { name: /Gmail/ }).click();
  await expect(page).toHaveURL(/\/onboarding\/ready$/);
  await page.getByRole("button", { name: /Open Akatsuki/ }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto("/inbox");
  await expect(page.getByRole("listbox", { name: "Inbox conversations" })).toBeVisible();
}
