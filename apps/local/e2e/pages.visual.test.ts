import { expect } from "@playwright/test";

import { open } from "./open";
import { test } from "./test";

/** Overview, Diff's list of files, and what the pages share (ADR-160): the switch, the Wizard's foot. */
const WIZARD = "#wizard?entry=branch%3Awt%2Fsteep-alarm&step=1";

test.describe("a switch is slim, and pressed from a little past its edge", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Settings': no higher than 26 px, each option hit 5 px over and under it, and none of its neighbor's", async ({
    page,
  }) => {
    await open(page, "#overview");
    await page.keyboard.press("p");
    const segs = page.locator(".modal .seg:not(.swpick .seg)");
    await expect(segs.first()).toBeVisible();
    for (const h of await segs.evaluateAll((all) =>
      all.map((x) => x.getBoundingClientRect().height)
    )) {
      expect(h).toBeLessThanOrEqual(26);
    }
    const missed = await segs.evaluateAll((all) =>
      all.flatMap((seg) =>
        [...seg.querySelectorAll("button")].flatMap((b) => {
          b.scrollIntoView({ block: "center" });
          const r = b.getBoundingClientRect();
          return [
            [r.left + r.width / 2, r.top - 5],
            [r.left + r.width / 2, r.bottom + 5],
            [r.left + 1, r.top + 2],
            [r.right - 1, r.bottom - 2],
          ].flatMap(([x, y]) =>
            document.elementFromPoint(x!, y!) === b ? [] : [b.textContent]
          );
        })
      )
    );
    expect(missed).toEqual([]);
  });
});

for (const [width, height, side] of [
  [390, 844, 16],
  [820, 1100, 16],
  [1440, 900, 32],
  [2560, 1440, 32],
] as const) {
  test(`${width}px: the Wizard's foot gives its buttons room all round, on the edges of the cards over it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, WIZARD);
    const at = await page.evaluate(() => {
      const z = Number(document.documentElement.style.zoom || 1);
      const bar = document.querySelector(".wnav")!.getBoundingClientRect();
      const btns = [...document.querySelectorAll(".wnav .btn")].map((x) =>
        x.getBoundingClientRect()
      );
      const card = document.querySelector(".wcard h2")!.getBoundingClientRect();
      return {
        over: (Math.min(...btns.map((b) => b.top)) - bar.top) / z,
        under: (bar.bottom - Math.max(...btns.map((b) => b.bottom))) / z,
        left: (Math.min(...btns.map((b) => b.left)) - bar.left) / z,
        right: (bar.right - Math.max(...btns.map((b) => b.right))) / z,
        off: Math.abs(Math.min(...btns.map((b) => b.left)) - card.left),
        foot: innerHeight - bar.bottom,
      };
    });
    for (const room of [at.over, at.under]) {
      // A zoomed page rounds to its own pixels
      expect(room).toBeGreaterThan(11.9);
    }
    expect(at.left).toBeGreaterThan(side - 0.1);
    expect(at.right).toBeGreaterThan(side - 0.1);
    expect(at.off).toBeLessThan(1);
    expect(at.foot).toBeLessThan(1);
  });
}
