import { expect, test } from "@playwright/test";

import { open, overflow } from "./open";

const views = {
  overview: "#overview",
  review: "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md&node=0.2",
  wizard: "#wizard?entry=branch%3Awt%2Fsteep-alarm&step=1",
  files: "#files?entry=branch%3Awt%2Fbig&file=src%2Fbrew.ts",
  prs: "#prs",
  diff: "#diff?entry=branch%3Awt%2Fsteep-alarm",
};
const widths = [390, 768, 1024, 1440];

for (const theme of ["light", "dark"] as const) {
  for (const width of widths) {
    test.describe(`${width}px, ${theme}`, () => {
      test.use({ viewport: { width, height: width < 900 ? 844 : 900 } });

      for (const [name, hash] of Object.entries(views)) {
        test(`${name}: nothing past the window's edge, and as it looked`, async ({
          page,
        }) => {
          await open(page, hash, theme);
          expect(await overflow(page)).toEqual([]);
          await expect(page).toHaveScreenshot(`${name}-${width}-${theme}.png`);
        });
      }

      test("Help's shortcuts fit their dialog", async ({ page }) => {
        await open(page, views.review, theme);
        await page.keyboard.press("F1");
        await page.keyboard.press("Digit2");
        const fits = await page.evaluate(() => {
          const mb = document.querySelector(".modal .mb")!;
          return mb.scrollWidth <= mb.clientWidth + 1;
        });
        expect(fits).toBe(true);
        await expect(page).toHaveScreenshot(`help-${width}-${theme}.png`);
      });
    });
  }
}
