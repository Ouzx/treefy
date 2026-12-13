import { expect, test } from "@playwright/test";

import { open } from "./open";

/**
 * How fast the app draws a long change: a card of 7,000 added lines opens with its first lines in sight, scrolls through without a
 * slow frame, and folds and unfolds at once. Budgets with room for a busy machine; a regression of the kind fixed in v0.16 to v0.18
 * (every line drawn, 55 ms frames, 300 ms presses) fails them.
 */
test.use({ viewport: { width: 1440, height: 900 } });

const LONG =
  "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md&node=0.2&file=src%2Fmeta%2Fsnapshot.json&hunk=0";

test("a 7,000-line card opens with its lines in sight within a second", async ({
  page,
}) => {
  await open(page, "#overview");
  const started = Date.now();
  await page.goto(`${process.env.TREEFY_E2E_URL!.replace(/\?.*$/, "")}${LONG}`);
  await page.locator(".chgpane .chg.sel [data-vi]").first().waitFor();
  expect(Date.now() - started).toBeLessThan(1000);
  // Only the lines near the view are drawn
  expect(
    await page.locator(".chgpane .chg.sel [data-vi]").count()
  ).toBeLessThan(400);
});

test("scrolling through it, no frame slower than 50 ms at the 95th percentile", async ({
  page,
}) => {
  await open(page, LONG);
  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((done) => {
        const pane = document.querySelector<HTMLElement>(".chgpane")!;
        const out: number[] = [];
        let last = performance.now();
        const end = last + 3000;
        const step = (now: number) => {
          out.push(now - last);
          last = now;
          pane.scrollBy(0, 400);
          if (now < end) {
            requestAnimationFrame(step);
          } else {
            done(out.slice(2));
          }
        };
        requestAnimationFrame(step);
      })
  );
  const sorted = [...frames].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
  expect(p95).toBeLessThan(50);
});

test("folding and unfolding it takes under 150 ms each", async ({ page }) => {
  await open(page, LONG);
  for (let i = 0; i < 2; i++) {
    const took = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          const start = performance.now();
          document
            .querySelector<HTMLElement>(".chgpane .chg.sel > .ch")!
            .click();
          requestAnimationFrame(() =>
            requestAnimationFrame(() => done(performance.now() - start))
          );
        })
    );
    expect(took).toBeLessThan(150);
  }
});
