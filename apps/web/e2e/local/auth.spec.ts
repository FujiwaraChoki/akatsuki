// Against the LOCAL Convex harness (AKATSUKI_E2E_LOCAL=1): real Better Auth email-OTP sign-in, the user rows
// (trigger or me.bootstrap), onboarding with no skip, error copy when the sync worker is down, sign-out.
// The harness runs EMAIL_TRANSPORT=console, so the code is read from the function logs (./otp.ts).
import { expect, test } from "@playwright/test";
import { walkIntro } from "../onboarding";
import { readOtp } from "./otp";

test("email code sign-in, onboarding without a skip, worker errors, sign-out", async ({ page }) => {
  const email = `web-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  page.on("console", (m) => console.info("[console]", m.type(), m.text().slice(0, 300)));
  page.on("requestfailed", (r) => console.info("[failed]", r.method(), r.url(), r.failure()?.errorText));
  page.on("response", (r) => {
    if (r.status() >= 400) console.info("[http]", r.status(), r.request().method(), r.url());
  });
  await page.goto("/");
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByLabel("Email").fill(email);
  const code = readOtp(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByLabel("Code")).toBeVisible();
  await page.getByLabel("Code").fill(await code);
  await page.getByRole("button", { name: "Sign in" }).click();

  // A new user (billing off on the harness) walks Welcome and Keys, then lands on "connect a mailbox" (D-142).
  await walkIntro(page, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Bring your inbox." })).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding$/);

  // Without a sync worker (or with one that has no Google client, as under `make e2e-web`): the error copy of
  // §15, not a crash.
  await page.getByRole("button", { name: /Gmail/ }).click();
  await expect(page.getByRole("alert")).toContainText(/could not be reached|not available/);

  // No mailbox, no app: there is no skip, and the app itself sends an unfinished user back here.
  await expect(page.getByRole("button", { name: /later|skip/i })).toHaveCount(0);
  await page.goto("/inbox");
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { name: "Bring your inbox." })).toBeVisible();

  // Sign out is the one way off a step.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByRole("heading", { name: "Mail at the speed of thought." })).toBeVisible();
});
