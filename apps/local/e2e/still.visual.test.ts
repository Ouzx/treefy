import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, rests } from "./open";
import { test } from "./test";

// Nothing on a page moves by itself while you read: on a big change whose first cards have little or nothing to draw (e2e/setup.ts, the
// attic), at rest after each way to scroll it

const attic = () =>
  `entry=${encodeURIComponent(`commit:${process.env.TREEFY_E2E_ATTIC}`)}`;

/**
 * What moves while no one touches the page, for a second and a half of frames: how many places all of it had, and the first few things
 * that had more than one, each with its places.
 */
const moving = (page: Page) =>
  page.evaluate(async () => {
    const seen = new Map<string, Set<string>>();
    const see = (what: string, at: string) =>
      seen.set(what, (seen.get(what) ?? new Set()).add(at));
    const end = performance.now() + 1500;
    let frames = 0;
    while (performance.now() < end || frames < 60) {
      await new Promise(requestAnimationFrame);
      frames += 1;
      see("the address", location.hash);
      for (const pane of document.querySelectorAll(
        ".chgpane, .flowpane, .wmain"
      )) {
        see(pane.className, `${pane.scrollTop} of ${pane.scrollHeight}`);
      }
      for (const [i, el] of document
        .querySelectorAll(".chg, .blk, .room, .onerow.sel, .minimap.on .mm")
        .entries()) {
        const r = el.getBoundingClientRect();
        see(
          `${i} ${(el as HTMLElement).dataset.hunk ?? el.className}`,
          `${r.top.toFixed(1)} + ${r.height.toFixed(1)}`
        );
      }
    }
    return [...seen]
      .filter(([, at]) => at.size > 1)
      .slice(0, 6)
      .map(
        ([what, at]) => `${what}: ${at.size}, ${[...at].slice(0, 5).join("; ")}`
      );
  });

for (const { wide, high, scale, size } of [
  { wide: 1440, high: 900, scale: 1, size: 1 },
  { wide: 2560, high: 1440, scale: 1, size: 1 },
  { wide: 1600, high: 900, scale: 1.25, size: 1.25 },
]) {
  test.describe(`${wide}px, ${scale * 100}%`, () => {
    test.use({
      viewport: { width: wide, height: high },
      deviceScaleFactor: scale,
    });

    for (const minimap of ["on", "auto"]) {
      test(`nothing moves at rest, by the wheel, the keys or a press in the tree: minimap ${minimap}`, async ({
        page,
      }) => {
        await open(
          page,
          `#review?${attic()}`,
          "dark",
          undefined,
          undefined,
          false,
          { minimap, scale: size, lines: wide === 1440 ? "whole" : "around" }
        );
        await page.locator(".blk .chg").first().waitFor();
        const pane = (await page.locator(".chgpane").boundingBox())!;
        const settled = async (how: string) => {
          await page.waitForTimeout(700);
          await rests(page);
          expect(await moving(page), how).toEqual([]);
        };
        await settled("opened");
        await page.mouse.move(
          pane.x + pane.width / 2,
          pane.y + pane.height / 2
        );
        for (let i = 0; i < 5; i++) {
          for (let k = 0; k < 3; k++) {
            await page.mouse.wheel(0, 120);
            await page.waitForTimeout(30);
          }
          await settled(`the wheel, ${i + 1}`);
        }
        for (const key of ["KeyS", "KeyS", "ArrowDown", "Shift+KeyS", "KeyW"]) {
          await page.keyboard.press(key);
          await settled(key);
        }
        for (const name of [
          "One line each",
          "Pictures of it",
          "Shelf 3",
          "Moved as they are",
        ]) {
          await page
            .locator(".flowpane .onerow", {
              has: page.locator(".onename", { hasText: name }),
            })
            .first()
            .click();
          await settled(name);
        }
      });
    }
  });
}

test("in Diff and the Wizard too: nothing moves at rest", async ({ page }) => {
  for (const [view, pane] of [
    [`#diff?${attic()}&file=attic%2Fold%2Fmoved0.ts`, ".chgpane"],
    [`#wizard?${attic()}&step=0`, ".wmain"],
  ] as const) {
    await open(page, view, "dark", undefined, undefined, false, {
      minimap: "on",
    });
    await page.locator(`${pane} .chg[data-hunk]`).first().waitFor();
    await page.locator(pane).hover();
    for (const by of [0, 300, 900]) {
      await page.mouse.wheel(0, by);
      await page.waitForTimeout(700);
      await rests(page);
      expect(await moving(page), `${view} by ${by}`).toEqual([]);
    }
  }
});

test("a card with nothing to draw is its header alone; a picture is drawn, in as much room before it's read as after", async ({
  page,
}) => {
  let arrive = () => {};
  const held = new Promise<void>((done) => (arrive = done));
  await page.route(/shelf\.png/, async (r) => {
    await held;
    await r.continue();
  });
  await open(page, `#review?${attic()}`, "dark", undefined, undefined, false, {
    minimap: "on",
  });
  const card = (name: string) =>
    page.locator(".chg", { hasText: name }).first();
  const go = async (name: string) => {
    await page
      .locator(".flowpane .onerow", {
        has: page.locator(".onename", { hasText: name }),
      })
      .first()
      .click();
    await rests(page);
  };
  for (const [node, file] of [
    ["Moved as they are", "moved0.ts"],
    ["Pictures of it", "tea.bin"],
    ["Nothing in it yet", "empty.txt"],
    ["Its script", "run.sh"],
  ] as const) {
    await go(node);
    await expect(card(file)).toBeVisible();
    await expect(card(file).locator(".cbody, .minimap")).toHaveCount(0);
    expect((await card(file).boundingBox())!.height, file).toBeLessThan(44);
  }
  await go("Pictures of it");
  const shelf = card("shelf.png");
  const high = (await shelf.boundingBox())!.height;
  arrive();
  await expect(shelf.locator("img.in")).toHaveCount(2);
  await expect(shelf.locator(".minimap")).toHaveCount(0);
  expect((await shelf.boundingBox())!.height).toBe(high);
});
