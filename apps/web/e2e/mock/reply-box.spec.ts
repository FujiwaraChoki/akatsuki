// The reader's reply box is pinned to the foot of the reading pane (SPEC §3.1.5): on the bottom edge under a short
// thread, floating over a long one, with the last message scrolling clear above it. Measured on the real layout,
// at three-pane width and on a phone (where the back bar shares the pane).
import { expect, type Page, test } from "@playwright/test";
import { onboard } from "../onboarding";

const composer = (page: Page) => page.getByRole("dialog", { name: /New message|Reply|Forward/ });

async function open(page: Page, subject: string) {
  await page.goto("/inbox");
  await page.getByRole("option").filter({ hasText: subject }).first().click();
  await expect(page.locator(".ak-thread__messages")).toBeVisible();
  await expect(page.locator(".ak-message__loading")).toHaveCount(0);
}

/** Viewport rectangles of the pane, the box and the newest message, and how far the pane scrolls. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const pane = document.querySelector(".ak-reading")!;
    const [p, box, last] = [
      rect(".ak-reading"),
      rect(".ak-replybox"),
      rect(".ak-thread__messages > li:last-child"),
    ];
    return {
      gap: Math.round(p.bottom - box.bottom),
      boxTop: Math.round(box.top),
      lastBottom: Math.round(last.bottom),
      overflow: pane.scrollHeight - pane.clientHeight,
      scrollTop: Math.round(pane.scrollTop),
    };
  });

/** The box is `inset` px above the pane's bottom edge (a pixel of slack: the mail's line boxes are fractional). */
const pinned = (m: { gap: number }, inset: number) => expect(Math.abs(m.gap - inset)).toBeLessThanOrEqual(1);

const toEnd = (page: Page) =>
  page.evaluate(() => {
    const pane = document.querySelector(".ak-reading")!;
    pane.scrollTop = pane.scrollHeight;
  });

async function checkReplyActions(page: Page) {
  const respond = page.getByRole("group", { name: "Respond" });
  for (const name of ["Reply all", "Forward"]) {
    const alt = respond.getByRole("button", { name });
    await expect(alt).toBeVisible();
    const inside = await alt.evaluate((el) => {
      const [a, b] = [
        el.getBoundingClientRect(),
        document.querySelector(".ak-replybox")!.getBoundingClientRect(),
      ];
      return a.top >= b.top && a.bottom <= b.bottom && a.left >= b.left && a.right <= b.right;
    });
    expect(inside, name).toBe(true);
  }
  return respond;
}

for (const size of [
  { name: "three panes", width: 1360, height: 850, gap: 20 },
  { name: "phone", width: 390, height: 844, gap: 16 },
]) {
  test(`${size.name}: the reply box sits on the foot of the reading pane, short thread or long`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await onboard(page);

    // A short thread: the box is at the bottom (not under the message), and the pane has nothing to scroll.
    await open(page, "Early access starts today");
    const short = await measure(page);
    pinned(short, size.gap);
    expect(short.overflow).toBe(0);
    expect(short.boxTop - short.lastBottom).toBeGreaterThan(100);

    // A long one (every message open): the box stays put while the mail scrolls under it…
    await open(page, "Welcome aboard");
    await page.keyboard.press("Shift+X");
    await expect.poll(async () => (await measure(page)).overflow).toBeGreaterThan(200);
    const top = await measure(page);
    pinned(top, size.gap);
    expect(top.lastBottom).toBeGreaterThan(top.boxTop);
    // …and at the end the newest message stands clear above it.
    await toEnd(page);
    const end = await measure(page);
    pinned(end, size.gap);
    expect(end.scrollTop).toBeGreaterThan(0);
    expect(end.lastBottom).toBeLessThanOrEqual(end.boxTop + 1);

    // Reply all and Forward stay inside the box. Forward opens the composer.
    await page.locator(".ak-replybox").hover();
    const respond = await checkReplyActions(page);
    await respond.getByRole("button", { name: "Forward" }).click();
    await expect(composer(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(composer(page)).toBeHidden();
    // r still answers from the keyboard, and the box is back in place once the composer closes.
    await page.keyboard.press("r");
    await expect(composer(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(composer(page)).toBeHidden();
    await expect(page.locator(".ak-replybox")).toBeVisible();
    pinned(await measure(page), size.gap);
  });
}

test.describe("a short landscape screen", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test("reply actions scroll with the box at the end of the message", async ({ page }) => {
    await onboard(page);
    await open(page, "Early access starts today");
    expect((await measure(page)).boxTop).toBeGreaterThan(390);
    await toEnd(page);
    pinned(await measure(page), 20);
    const respond = await checkReplyActions(page);
    await respond.getByRole("button", { name: "Reply all" }).tap();
    await expect(composer(page)).toBeVisible();
  });
});
