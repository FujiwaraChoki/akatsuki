// Welcome, profile and shortcut practice before connecting a mailbox.
import { expect, type Page } from "@playwright/test";

export async function walkIntro(page: Page, opts: { timeout?: number } = {}) {
  await expect(page.getByRole("heading", { name: "Welcome to Akatsuki." })).toBeVisible(opts);
  await page.getByRole("button", { name: /Begin/ }).click();
  await page.getByLabel("Your name").fill("Sam");
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Try five shortcuts." })).toBeVisible();
  for (const k of ["j", "k", "e", "r", "ControlOrMeta+k", "Escape"]) await page.keyboard.press(k);
  await page.getByRole("button", { name: /Continue/ }).click();
}

// Complete setup with the mock mailbox and open the inbox.
const CODE = "123456";

async function signIn(page: Page) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByLabel("Email").fill("you@example.com");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Code").fill(CODE);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function onboard(page: Page) {
  await signIn(page);
  await walkIntro(page);
  await expect(page.getByRole("heading", { name: "Connect your mailbox." })).toBeVisible();
  await page.getByRole("button", { name: /Gmail/ }).click();
  await expect(page).toHaveURL(/\/onboarding\/ready$/);
  await page.getByRole("button", { name: /Open Akatsuki/ }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto("/inbox");
  await expect(page.getByRole("listbox", { name: "Inbox conversations" })).toBeVisible();
}
