// The two device-local onboarding steps (D-142), walked the way a person does: Welcome, then the five practice keys.
import { expect, type Page } from "@playwright/test";

export async function walkIntro(page: Page, opts: { timeout?: number } = {}) {
  await expect(page.getByRole("heading", { name: "Welcome to Akatsuki." })).toBeVisible(opts);
  await page.getByRole("button", { name: /Begin/ }).click();
  await expect(page.getByRole("heading", { name: "Five keys, then you fly." })).toBeVisible();
  for (const k of ["j", "k", "e", "r", "ControlOrMeta+k", "Escape"]) await page.keyboard.press(k);
  await page.getByRole("button", { name: /Continue/ }).click();
}
