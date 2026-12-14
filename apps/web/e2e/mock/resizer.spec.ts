// The list/reader divider: drag it to widen the reader, the width survives a reload, double-click resets it.
import { expect, test } from "@playwright/test";
import { onboard } from "../onboarding";

test("drag the divider to resize the reading pane", async ({ page }) => {
  await onboard(page);
  const reader = page.getByRole("region", { name: "Reading pane" });
  const handle = page.getByRole("separator", { name: "Resize reading pane" });
  await expect(handle).toBeVisible();
  const before = (await reader.boundingBox())!.width;

  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 150, y, { steps: 6 });
  await page.mouse.up();
  const widened = (await reader.boundingBox())!.width;
  expect(widened).toBeGreaterThan(before + 140);
  if (process.env.AKATSUKI_E2E_SHOTS) await page.screenshot({ path: process.env.AKATSUKI_E2E_SHOTS });

  await page.reload();
  await expect(handle).toBeVisible();
  expect(Math.abs((await reader.boundingBox())!.width - widened)).toBeLessThan(2);

  // The list keeps at least 320px however far the divider goes.
  const again = (await handle.boundingBox())!;
  await page.mouse.move(again.x + 4, again.y + again.height / 2);
  await page.mouse.down();
  await page.mouse.move(0, again.y + again.height / 2, { steps: 6 });
  await page.mouse.up();
  const list = (await page.locator(".ak-listpane").boundingBox())!.width;
  expect(list).toBeGreaterThanOrEqual(319);

  await handle.dblclick();
  expect(Math.abs((await reader.boundingBox())!.width - before)).toBeLessThan(2);

  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  expect(Math.round((await reader.boundingBox())!.width)).toBe(Math.round(before) + 16);
});
