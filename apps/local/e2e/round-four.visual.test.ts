import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open } from "./open";
import { test } from "./test";

// The fourth round of the calm app (ADR-171): each page of a change keeps its place, and what's picked on one opens on the others

const STEEP = "entry=branch%3Awt%2Fsteep-alarm";
const TWO = () => `entry=commit%3A${process.env.TREEFY_E2E_TWO}`;
const tab = (page: Page, name: string) =>
  page.locator(".tabs").getByRole("button", { name, exact: true }).click();
/** The address's own words: the page and what it names. */
const at = (page: Page) =>
  page.evaluate(() => {
    const [view, q] = location.hash.slice(1).split("?");
    return { view, ...Object.fromEntries(new URLSearchParams(q)) } as Record<
      string,
      string
    >;
  });
const top = (page: Page, css: string) =>
  page.locator(css).evaluate((el) => Math.round(el.scrollTop));
/** Opens the app on the browser's own clock, as scrolls take their time. */
const start = (page: Page, hash: string) =>
  open(page, hash, "dark", undefined, undefined, false);

test("the Wizard, another page and back: its step, its card and its scroll", async ({
  page,
}) => {
  await start(page, `#wizard?${STEEP}`);
  await page.locator(".wlist .wi").nth(2).click();
  await page.locator(".wmain .chg .ch").first().click();
  await page.waitForTimeout(400);
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, 220);
  await page.waitForTimeout(400);
  const was = await at(page);
  expect(was).toMatchObject({ step: "2" });
  expect(was.pick).toBeTruthy();
  const y = await top(page, ".wmain");
  for (const name of ["Review", "Diff", "Overview"]) {
    await tab(page, name);
    await page.waitForTimeout(700);
    await tab(page, "Wizard");
    await page.waitForTimeout(900);
    expect(await at(page), name).toEqual(was);
    expect(Math.abs((await top(page, ".wmain")) - y), name).toBeLessThan(3);
  }
});

test("what's picked on a page is where the others open", async ({ page }) => {
  await start(page, `#wizard?${STEEP}`);
  await page.locator(".wlist .wi").nth(1).click();
  await page.waitForTimeout(300);
  const step = JSON.parse(
    (await page.locator(".wcard").getAttribute("data-at"))!
  ) as { file: string };
  await tab(page, "Review");
  await page.waitForTimeout(900);
  // The step's change, where Review reads it
  expect((await at(page)).file).toBe(step.file);
  // Another node, picked by hand: the Wizard opens at its step, not at the one it was left at
  await page
    .locator('.flowpane .onerow[data-key="docs/brew.md#steep"]')
    .click();
  await page.waitForTimeout(600);
  const { doc, node } = await at(page);
  expect(doc).toBeTruthy();
  await tab(page, "Wizard");
  await page.waitForTimeout(600);
  const there = await at(page);
  expect(there.step).not.toBe("1");
  expect(there.doc).toBeUndefined();
  // And Review again is as it was left
  await tab(page, "Review");
  await page.waitForTimeout(700);
  expect(await at(page)).toMatchObject({ doc, node });
});

test("Diff comes back at its card and its scroll", async ({ page }) => {
  await start(page, `#diff?${TWO()}`);
  await page.locator(".chgpane .chg .ch").last().click();
  await page.waitForTimeout(500);
  const was = await at(page);
  const y = await top(page, ".diffpanes > .chgpane");
  await tab(page, "Files");
  await page.waitForTimeout(500);
  expect(await at(page)).toMatchObject({ view: "files", file: was.file });
  await tab(page, "Diff");
  await page.waitForTimeout(900);
  expect(await at(page)).toEqual(was);
  expect(Math.abs((await top(page, ".diffpanes > .chgpane")) - y)).toBeLessThan(
    3
  );
});
