import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, rests, still } from "./open";
import { test } from "./test";

// A card taller than the pane folds in one frame (ADR-172): where the page lands, and what's seen on the way
const LONG = () => `entry=commit%3A${process.env.TREEFY_E2E_MANY}`;

test.use({ viewport: { width: 1440, height: 900 } });

/** The most of the pane, in px down its middle, with neither a card nor words on it. */
const bare = (page: Page) =>
  page.locator(".chgpane").evaluate((pane) => {
    const r = pane.getBoundingClientRect();
    let [most, run] = [0, 0];
    for (let y = r.top + 8; y < r.bottom - 8; y += 8) {
      const at = document.elementFromPoint(r.left + r.width / 2, y);
      run = at?.closest(".room, .vgap") ? run + 8 : 0;
      most = Math.max(most, run);
    }
    return most;
  });
/** How far under the pane's top the card picked is, and how far it was from there at most over the next `ms`, frame by frame. */
const way = (page: Page, ms: number) =>
  page.evaluate(async (ms) => {
    const pane = document.querySelector(".chgpane")!;
    const at = () =>
      (document.querySelector(".chg.sel")?.getBoundingClientRect().top ?? 0) -
      pane.getBoundingClientRect().top;
    const out: number[] = [];
    const end = performance.now() + ms;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      out.push(at());
    }
    return { far: Math.min(...out), last: out.at(-1)! };
  }, ms);

for (const view of ["review", "diff"]) {
  test(`${view}: tall cards checked one after another by Space leave the next one at the pane's top, never flown in from above`, async ({
    page,
  }) => {
    await open(page, `#${view}?${LONG()}`, "dark", undefined, undefined, false);
    if (view === "review") {
      await page.keyboard.press("KeyD");
    }
    await rests(page);
    for (let i = 0; i < 4; i++) {
      const [, { far, last }] = await Promise.all([
        page.keyboard.press("Space"),
        way(page, 900),
      ]);
      expect(last).toBeGreaterThan(-2);
      expect(last).toBeLessThan(140);
      expect(far).toBeGreaterThan(-900);
    }
    await still(page);
    expect(await bare(page)).toBeLessThan(80);
  });

  test(`${view}: a tall card folded by its header leaves no empty room in view`, async ({
    page,
  }) => {
    await open(page, `#${view}?${LONG()}`, "dark", undefined, undefined, false);
    await rests(page);
    await page.locator(".chgpane .chg .ch .fp").first().click();
    await still(page);
    await page.waitForTimeout(300);
    expect(await bare(page)).toBeLessThan(80);
  });
}
