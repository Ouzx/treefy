import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, rests } from "./open";
import { test } from "./test";

// A picture pressed opens over the page (ADR-173): the attic's shelf has two sides, its cup one
const CHANGE = `entry=commit%3A`;
const said = (page: Page) => page.locator(".lpic img.on").getAttribute("alt");

for (const view of ["diff", "review"]) {
  test(`${view}: a picture opens large, its two sides a key apart, the next one another, and closing it leaves the page as it was`, async ({
    page,
  }) => {
    await open(page, `#${view}?${CHANGE}${process.env.TREEFY_E2E_ATTIC}`);
    const after = page.getByRole("button", {
      name: "Look at attic/shelf.png, after, large",
    });
    await expect(async () => {
      if (!(await after.count())) {
        await page.locator(".chgpane").evaluate((x) => x.scrollBy(0, 1200));
      }
      await after.scrollIntoViewIfNeeded({ timeout: 500 });
    }).toPass();
    await expect(after.locator("img.in")).toBeVisible();
    // Review tells what's read once the scroll is over
    await rests(page);
    const hash = await page.evaluate(() => location.hash);
    await after.click();
    const box = page.locator(".modal.lbox");
    await expect(box).toBeVisible();
    expect(await said(page)).toBe("attic/shelf.png, after");
    // Space looks at the other side, and marks nothing under it
    const marks = await page.locator(".chg.done").count();
    await page.keyboard.press("Space");
    expect(await said(page)).toBe("attic/shelf.png, before");
    // The arrows go to the change's other picture and back
    const [a, b] = (await box.locator(".lway.next").isEnabled())
      ? ["ArrowRight", "ArrowLeft"]
      : ["ArrowLeft", "ArrowRight"];
    await page.keyboard.press(a!);
    expect(await said(page)).toBe("attic/cup.png, added");
    await page.keyboard.press(b!);
    expect(await said(page)).toBe("attic/shelf.png, before");
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    expect(await page.locator(".chg.done").count()).toBe(marks);
    expect(await page.evaluate(() => location.hash)).toBe(hash);
    // A press on the ground around it closes it too
    await after.click();
    await expect(box).toBeVisible();
    await page.waitForTimeout(300);
    await page.mouse.click(140, 400);
    await expect(box).toHaveCount(0);
  });
}

test("a picture zooms by a press, the wheel and the keys, and a drag moves it without closing it", async ({
  page,
}) => {
  await open(page, `#diff?${CHANGE}${process.env.TREEFY_E2E_ATTIC}`);
  const after = page.getByRole("button", {
    name: "Look at attic/shelf.png, after, large",
  });
  await expect(async () => {
    if (!(await after.count())) {
      await page.locator(".chgpane").evaluate((x) => x.scrollBy(0, 1200));
    }
    await after.click({ timeout: 500 });
  }).toPass();
  const scale = () =>
    page
      .locator(".lpic")
      .evaluate((x) => new DOMMatrix((x as HTMLElement).style.transform).a);
  const size = page.viewportSize()!;
  const [x, y] = [size.width / 2, size.height / 2];
  await page.waitForTimeout(300);
  await page.mouse.click(x, y);
  expect(await scale()).toBeGreaterThan(1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 90, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator(".modal.lbox")).toBeVisible();
  const dragged = await scale();
  expect(dragged).toBeGreaterThan(1);
  await page.mouse.wheel(0, -200);
  await expect.poll(scale).toBeGreaterThan(dragged);
  await page.waitForTimeout(300);
  await page.mouse.click(x, y);
  expect(await scale()).toBe(1);
  await page.keyboard.press("=");
  expect(await scale()).toBe(1.5);
});

test("a picture zoomed goes back to where it came from; a field under it takes nothing typed, and what opens over it has its keys", async ({
  page,
}) => {
  await open(
    page,
    `#diff?${CHANGE}${process.env.TREEFY_E2E_ATTIC}`,
    "dark",
    undefined,
    undefined,
    false
  );
  const after = page.getByRole("button", {
    name: "Look at attic/shelf.png, after, large",
  });
  await expect(async () => {
    if (!(await after.count())) {
      await page.locator(".chgpane").evaluate((x) => x.scrollBy(0, 1200));
    }
    await after.scrollIntoViewIfNeeded({ timeout: 500 });
  }).toPass();
  await rests(page);
  await page.keyboard.press("KeyT");
  const field = page.locator(".dock textarea").first();
  await field.fill("hi");
  await after.click();
  const box = page.locator(".modal.lbox");
  await expect(box).toBeVisible();
  await page.keyboard.type("xyz");
  await expect(field).toHaveValue("hi");
  await page.keyboard.press("Control+KeyK");
  await page.keyboard.type("dad = a");
  await expect(page.locator(".palette input")).toHaveValue("dad = a");
  await page.keyboard.press("Escape");
  await expect(page.locator(".palette")).toHaveCount(0);
  await expect(box).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("=");
  }
  await page.waitForTimeout(300);
  await page.keyboard.press("Escape");
  // At its end, wherever a busy machine's frames fall, it lies on the one pressed
  const off = await page.evaluate(() => {
    const thumb = [
      ...document.querySelectorAll<HTMLElement>(".img-open img"),
    ].find((x) => (x as HTMLImageElement).alt === "attic/shelf.png, after")!;
    const pic = document.querySelector(".lpic")!;
    for (const a of pic.getAnimations()) {
      a.pause();
      a.currentTime = Number(a.effect!.getComputedTiming().endTime);
    }
    const [a, b] = [pic.querySelector("img.on")!, thumb].map((x) =>
      x.getBoundingClientRect()
    );
    return Math.hypot(a!.left - b!.left, a!.top - b!.top);
  });
  expect(off).toBeLessThan(2);
  await expect(box).toHaveCount(0);
});
