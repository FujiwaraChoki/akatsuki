// The reader's quick bar is pinned to the foot of the reading pane (SPEC §3.1.5): on the bottom edge under a short
// thread, floating over a long one, with the last message scrolling clear above it. Measured on the real layout,
// at three-pane width and on a phone (where the back bar shares the pane).
import { expect, type Page, test } from "@playwright/test";
import { onboard } from "../onboarding";

const composer = (page: Page) => page.getByRole("dialog", { name: /New message|Reply|Forward/ });

async function open(page: Page, subject: string) {
  await page.goto("/inbox");
  await page.getByRole("option").filter({ hasText: subject }).first().click();
  await expect(page.locator(".ak-thread__messages")).toBeVisible();
  await expect(page.getByRole("button", { name: "Write a reply" })).toBeVisible();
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

async function checkQuickBar(page: Page) {
  const respond = page.getByRole("group", { name: "Respond" });
  const options = respond.getByRole("button", { name: /^Reply options/ });
  await expect(options).toBeVisible();
  await expect(respond.getByRole("button", { name: "Write a reply" })).toBeVisible();
  const bar = respond.locator(".ak-replybox");
  await expect(bar).toBeInViewport({ ratio: 1 });
  // The recipient, writing target and actions should all fit on one line, even on the phone.
  expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(64);
  return options;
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

    // The alternate reply modes are reachable without hovering.
    const options = await checkQuickBar(page);
    await options.click();
    await expect(page.getByRole("menuitem", { name: /^Reply all/ })).toBeVisible();
    await page.getByRole("menuitem", { name: /^Forward/ }).click();
    await expect(page.getByRole("dialog", { name: "Forward" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(composer(page)).toBeHidden();
    // r still answers from the keyboard, and the box is back in place once the composer closes.
    await page.keyboard.press("r");
    await expect(page.getByRole("dialog", { name: "Reply" }).getByLabel("Message")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(composer(page)).toBeHidden();
    await expect(page.locator(".ak-replybox")).toBeVisible();
    pinned(await measure(page), size.gap);
  });
}

test("typing in the quick bar grows the reply upward and leaves the last message reachable", async ({
  page,
}) => {
  await onboard(page);
  await open(page, "Welcome aboard");
  await page.keyboard.press("Shift+X");
  await expect.poll(async () => (await measure(page)).overflow).toBeGreaterThan(200);
  await toEnd(page);
  const respond = page.getByRole("group", { name: "Respond" });
  const idle = (await respond.locator(".ak-replybox").boundingBox())!;
  await respond.getByRole("button", { name: "Write a reply" }).click();
  const reply = respond.getByRole("dialog", { name: "Reply" });
  const body = reply.getByLabel("Message", { exact: true });
  await expect(body).toBeFocused();
  await reply.getByRole("button", { name: "Send", exact: true }).click();
  await expect(body).toBeFocused();
  await page.keyboard.type("Thanks!");
  await expect(body).toHaveValue("Thanks!");
  const single = (await reply.boundingBox())!;
  expect(Math.abs(single.height - idle.height)).toBeLessThanOrEqual(1);
  await body.fill("Thanks!\n\nA few updates\n- The meeting moved.\n- I'll send a new invite.");
  await expect.poll(async () => (await reply.boundingBox())!.height).toBeGreaterThan(single.height);
  const multiline = (await reply.boundingBox())!;
  const bottom = (rect: { y: number; height: number }) => rect.y + rect.height;
  expect(Math.abs(bottom(multiline) - bottom(single))).toBeLessThanOrEqual(1);
  // Keyboard navigation uses scrollIntoView. Its clearance must grow along with the editor.
  const last = page.locator(".ak-thread__messages > li:last-child");
  await expect
    .poll(async () => {
      await last.evaluate((el) => el.scrollIntoView({ block: "end" }));
      return bottom((await last.boundingBox())!);
    })
    .toBeLessThanOrEqual(multiline.y + 1);
  await expect(last).toBeInViewport();
  await expect(reply.getByRole("button", { name: /^Send(?! later)/ })).toBeInViewport({ ratio: 1 });
  await reply.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Expand composer/ }).click();
  await expect(composer(page).getByLabel("Message", { exact: true })).toHaveValue(/I'll send a new invite/);
  await expect(composer(page).getByLabel("Subject")).toHaveValue(/^Re: /);
  await expect(composer(page).getByLabel("Message", { exact: true })).toBeFocused();
  await page.keyboard.press("Control+Shift+E");
  await expect(body).toBeFocused();
  await expect(body).toHaveValue(/I'll send a new invite/);
});

test("the quick bar paperclip attaches to the current reply on the first click", async ({ page }) => {
  await onboard(page);
  await open(page, "Early access starts today");
  const respond = page.getByRole("group", { name: "Respond" });
  const chooser = page.waitForEvent("filechooser");
  await respond.getByRole("button", { name: "Attach files" }).click();
  await (await chooser).setFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Draft") });
  const reply = respond.getByRole("dialog", { name: "Reply" });
  await expect(reply.getByRole("button", { name: "Remove notes.txt" })).toBeVisible();
  expect((await reply.boundingBox())!.height).toBeLessThan(200);
  await expect(reply.getByLabel("Message", { exact: true })).toHaveValue("");
});

test.describe("a short landscape screen", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test("reply actions scroll with the box at the end of the message", async ({ page }) => {
    await onboard(page);
    await open(page, "Early access starts today");
    expect((await measure(page)).boxTop).toBeGreaterThan(390);
    await toEnd(page);
    pinned(await measure(page), 20);
    const options = await checkQuickBar(page);
    await options.tap();
    await page.getByRole("menuitem", { name: /^Reply all/ }).tap();
    await expect(page.getByRole("dialog", { name: "Reply all" })).toBeVisible();
  });
});
