import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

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

const DIFF = "#diff?entry=branch%3Awt%2Fsteep-alarm";
const commit = (key: string) => `commit%3A${process.env[`TREEFY_E2E_${key}`]}`;

test.describe("Diff's list of files, beside its cards", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const list = (page: Page) => page.locator(".filespane .xtree");
  const cards = (page: Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".chgpane .chg")].map(
        (c) => c.dataset.hunk!.split("\0")[0]
      )
    );

  test("each file once, in the order of its cards, with its lines, what became of it and its check", async ({
    page,
  }) => {
    await open(page, DIFF);
    const rows = list(page).locator(".xr.file");
    await expect(rows).toHaveCount(4);
    expect(
      await rows.evaluateAll((all) =>
        all.map((x) => (x as HTMLElement).dataset.path)
      )
    ).toEqual(await cards(page));
    await expect(list(page).locator(".xtitle")).toHaveText("4 files");
    const log = rows.filter({ hasText: "log.ts" });
    await expect(log.locator(".cnt")).toHaveText("+1 −0");
    await expect(log.locator(".gst")).toHaveText("A");
    await expect(
      rows.filter({ hasText: "timer.ts" }).locator(".gst")
    ).toHaveText("M");
    await expect(rows.locator(".ck")).toHaveCount(4);
  });

  test("a press brings the file's card up, again too once you've scrolled off it; the keys' pick is the list's", async ({
    page,
  }) => {
    await open(
      page,
      `#diff?entry=${commit("MANY")}`,
      "dark",
      undefined,
      undefined,
      true,
      {}
    );
    const row = list(page).locator('[data-path="src/cups/cup40.ts"]');
    const up = () =>
      page.evaluate(() => {
        const pane = document
          .querySelector(".chgpane")!
          .getBoundingClientRect();
        const card = document
          .querySelector(".chg.sel")!
          .getBoundingClientRect();
        return Math.abs(card.top - pane.top) < 80;
      });
    await row.click();
    await expect(row).toHaveAttribute("aria-selected", "true");
    await expect.poll(up).toBe(true);
    await page.mouse.move(500, 500);
    await page.mouse.wheel(0, 3000);
    await expect.poll(up).toBe(false);
    await row.click();
    await expect.poll(up).toBe(true);
    // The next card by the keys, its row in sight in the list
    await page.locator(".chg.sel .ch").click();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("KeyS");
    }
    const next = list(page).locator('[data-path="src/cups/cup70.ts"]');
    await expect(next).toHaveAttribute("aria-selected", "true");
    await expect(next).toBeInViewport();
    // Never under the list's own title
    const [title, at] = await Promise.all(
      [list(page).locator(".xbar"), next].map((x) => x.boundingBox())
    );
    expect(at!.y).toBeGreaterThanOrEqual(title!.y + title!.height - 1);
  });

  test("a file's check marks all of it, as its card's does, and the file isn't picked for it; pressed again, none", async ({
    page,
  }) => {
    await open(page, `#diff?entry=${commit("MUST")}`);
    // A must-read file: one press on its own check is enough
    const row = list(page).locator('[data-path="src/timer.ts"]');
    const circle = row.locator(".ck");
    const card = page.locator(".chg", { hasText: "src/timer.ts" });
    await circle.click();
    await expect(circle).toHaveAttribute("aria-pressed", "true");
    await expect(row).toHaveClass(/done/);
    await expect(card).toHaveClass(/done/);
    expect(page.url()).not.toContain("file=");
    await circle.click();
    await expect(card).not.toHaveClass(/done/);
  });

  test("W and S in it walk it alone; A folds a folder and D opens it; one button folds them all", async ({
    page,
  }) => {
    await open(page, DIFF);
    const rows = list(page).locator("[data-path]");
    await rows.first().focus();
    const at = page.url();
    await page.keyboard.press("KeyS");
    await expect(rows.nth(1)).toBeFocused();
    expect(page.url()).toBe(at);
    await page.keyboard.press("KeyW");
    await page.keyboard.press("KeyA");
    await expect(rows).toHaveCount(1);
    await page.keyboard.press("KeyD");
    await expect(rows).toHaveCount(5);
    await list(page).getByRole("button", { name: "Fold all folders" }).click();
    await expect(rows).toHaveCount(1);
    await list(page)
      .getByRole("button", { name: "Unfold all folders" })
      .click();
    await expect(rows).toHaveCount(5);
  });

  test("X puts it away and back, as its button does, kept as the page opens again; the filter hides in it what it hides of the cards", async ({
    page,
  }) => {
    await open(page, DIFF);
    const panel = page.locator(".filespane");
    await expect(panel).toBeVisible();
    await page.keyboard.press("KeyX");
    await expect(panel).toHaveCount(0);
    await page.reload();
    await page.locator(".chg").first().waitFor();
    await expect(panel).toHaveCount(0);
    await page.getByRole("button", { name: "The list of files" }).click();
    await expect(panel).toBeVisible();
    await list(page).locator(".xr.file .ck").first().click();
    await page.keyboard.press("Shift+KeyF");
    await page
      .locator(".menu", { hasText: "Reviewed" })
      .getByText("Reviewed")
      .first()
      .click();
    await page.keyboard.press("Escape");
    await expect(list(page).locator(".xr.file")).toHaveCount(3);
    expect(await cards(page)).toHaveLength(3);
  });

  test("however deep a file, its name reads and its check stands inside the panel", async ({
    page,
  }) => {
    await open(page, `#diff?entry=${commit("DEEP")}`);
    const cut = await page.evaluate(() => {
      const pane = document.querySelector(".filespane")!;
      const { right } = pane.getBoundingClientRect();
      return [...pane.querySelectorAll(".xr.file")].flatMap((row) => {
        row.scrollIntoView({ block: "nearest" });
        const n = row.querySelector(".xn")!;
        const reads = n.scrollWidth <= n.clientWidth || n.clientWidth >= 72;
        return reads &&
          row.querySelector(".ck")!.getBoundingClientRect().right <= right
          ? []
          : [n.textContent];
      });
    });
    expect(cut).toEqual([]);
  });
});

test("on a phone Diff is its cards alone, with no button for a list there's no room for", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, DIFF);
  await expect(page.locator(".chg").first()).toBeVisible();
  await expect(page.locator(".filespane")).toBeHidden();
  await expect(page.locator(".dbar .ptoggle")).toBeHidden();
  await expect(page.locator(".dbar .ptoggle")).toHaveCount(1);
});
