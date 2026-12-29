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
    const segs = page.locator(
      ".modal .seg:not(.swpick .seg, .thpick, .thpick .seg)"
    );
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
  await expect(page.locator(".chead .ptoggle")).toBeHidden();
  await expect(page.locator(".chead .ptoggle")).toHaveCount(1);
});

/** What the server tells of a base ninety days in the making, made up: two or three commits a weekday, none at its weekends. */
const busy = (page: Page) =>
  page.route(/\/api\/about\?/, async (route) => {
    const r = await route.fetch();
    if (r.status() !== 200) {
      return route.fulfill({ response: r });
    }
    const days = Array.from({ length: 90 }, (_, i) =>
      i % 7 > 4 ? 0 : 2 + (i % 2)
    );
    await route.fulfill({
      response: r,
      json: {
        ...(await r.json()),
        pulse: { to: "2026-12-01T10:00:00Z", days },
      },
    });
  });
/** What moves on the page, by the name of its motion. */
const moving = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running")
      .map((a) => (a as CSSAnimation).animationName ?? "a transition")
  );

test.describe("Overview comes to rest, and answers the pointer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("its motion plays as it comes, then ends: nothing runs once it's read, nor draws a frame", async ({
    page,
  }) => {
    await busy(page);
    await open(page, "#overview", "dark", undefined, undefined, false);
    await page.mouse.move(720, 20);
    await expect(page.locator(".skel")).toHaveCount(0);
    await expect.poll(() => moving(page), { timeout: 12_000 }).toEqual([]);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const spent = async () =>
      (await cdp.send("Performance.getMetrics")).metrics.find(
        (m) => m.name === "TaskDuration"
      )!.value;
    const was = await spent();
    await page.waitForTimeout(4000);
    // A page whose dots beat spent 180 ms in these four seconds
    expect((await spent()) - was).toBeLessThan(0.06);
  });

  test("with less motion asked for, its numbers and its map are there at once, and no light follows the pointer", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await busy(page);
    await open(page, "#overview", "dark", undefined, undefined, false);
    await expect(page.locator(".band .v").nth(1)).toHaveText("10");
    await page.mouse.move(700, 180, { steps: 3 });
    await page.waitForTimeout(100);
    expect(
      await page
        .locator(".hero")
        .evaluate((el) => getComputedStyle(el, "::after").opacity)
    ).toBe("0");
    expect(await moving(page)).toEqual([]);
  });

  test("the wave says the day under the pointer, and nothing over the words above it", async ({
    page,
  }) => {
    await busy(page);
    await open(page, "#overview");
    const wave = page.locator(".hero-wave");
    await expect(wave).toHaveAttribute(
      "aria-label",
      "162 commits on main in 90 days"
    );
    const r = (await page.locator(".hero").boundingBox())!;
    const day = page.locator(".hw-day");
    await page.mouse.move(r.x + r.width - 1, r.y + r.height - 6);
    await expect(day).toHaveText("0 commits Dec 1");
    await page.mouse.move(r.x + (r.width * 81) / 89, r.y + r.height - 6);
    await expect(day).toHaveText("3 commits Nov 23");
    expect(
      await day.evaluate((el) => el.getBoundingClientRect().right)
    ).toBeLessThan(1440);
    await page.mouse.move(r.x + r.width / 2, r.y + 10);
    await expect(day).toHaveCount(0);
  });
});

test("a base that saw commits on a few days alone has no wave, a step at its end", async ({
  page,
}) => {
  await open(page, "#overview");
  await expect(page.locator(".band .skel")).toHaveCount(0);
  await expect(page.locator(".hero-wave")).toHaveCount(0);
});

test("Overview's atlas: a doc dragged stays where it's dropped, and the room around the docs drags the whole map, over a reload; a press on a doc opens it in place, and one button puts all back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#overview");
  const doc = page.locator(".mini-atlas .a-doc").last();
  await doc.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  const at = () => doc.getAttribute("transform");
  const own = await at();
  const box = (await doc.locator(".disc").boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  // Its name over it
  await expect(page.locator(".ma-name")).toHaveText("Telling you it's ready");
  await page.mouse.down();
  await page.mouse.move(x + 30, y - 24, { steps: 4 });
  await expect(doc).toHaveClass(/held/);
  await page.mouse.up();
  await page.waitForTimeout(400);
  // The drop is no press: nothing opened, the doc under the pointer
  await expect(page.locator(".pk")).toHaveCount(0);
  const moved = (await doc.locator(".disc").boundingBox())!;
  expect(Math.abs(moved.x + moved.width / 2 - x - 30)).toBeLessThan(2);
  expect(Math.abs(moved.y + moved.height / 2 - y + 24)).toBeLessThan(2);
  const put = await at();
  expect(put).not.toBe(own);
  await page.reload();
  await expect(doc).toHaveAttribute("transform", put!);

  // The room around the docs moves the whole map, and let go it opens nothing; kept over a reload too
  const map = page.locator(".mini-atlas > svg");
  await map.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  const from = (await doc.locator(".disc").boundingBox())!;
  const view = await map.getAttribute("viewBox");
  const room = (await page.locator(".ma-room").boundingBox())!;
  await page.mouse.move(room.x + 12, room.y + 12);
  await page.mouse.down();
  await page.mouse.move(room.x + 72, room.y + 40, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(page).toHaveURL(/#overview/);
  const gone = (await doc.locator(".disc").boundingBox())!;
  expect(Math.abs(gone.x - from.x - 60)).toBeLessThan(4);
  expect(Math.abs(gone.y - from.y - 28)).toBeLessThan(4);
  const panned = await map.getAttribute("viewBox");
  expect(panned).not.toBe(view);
  await page.reload();
  await expect(map).toHaveAttribute("viewBox", panned!);

  // The wheel zooms at the pointer, what's under it staying there, the page still; whole again, a wheel down is the page's
  const wide = async () =>
    Number((await map.getAttribute("viewBox"))!.split(" ")[2]);
  const whole = await wide();
  await map.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  const spot = (await doc.locator(".disc").boundingBox())!;
  const mid = [spot.x + spot.width / 2, spot.y + spot.height / 2] as const;
  const scrolled = () =>
    page.evaluate(() => document.scrollingElement!.scrollTop);
  const stood = await scrolled();
  await page.mouse.move(...mid);
  await page.waitForTimeout(350);
  await page.mouse.wheel(0, -400);
  await expect.poll(wide).toBeLessThan(whole * 0.7);
  await page.mouse.move(mid[0], mid[1] + 1);
  await page.waitForTimeout(300);
  const near = (await doc.locator(".disc").boundingBox())!;
  expect(near.width).toBeGreaterThan(spot.width * 1.4);
  expect(Math.abs(near.x + near.width / 2 - mid[0])).toBeLessThan(3);
  expect(Math.abs(near.y + near.height / 2 - mid[1])).toBeLessThan(3);
  expect(await scrolled()).toBe(stood);
  await page.mouse.wheel(0, 2000);
  await expect.poll(wide).toBe(whole);
  expect(await scrolled()).toBe(stood);
  await page.evaluate(() => scrollBy(0, -200));
  const up = await scrolled();
  await page.mouse.wheel(0, 100);
  await expect.poll(scrolled).toBeGreaterThan(up);
  await page.evaluate((to) => scrollTo(0, to), stood);
  await page.waitForTimeout(300);
  await page.locator(".ma-back").click();
  await expect(doc).toHaveAttribute("transform", own!);
  await expect(map).toHaveAttribute("viewBox", view!);
  await expect(page.locator(".ma-back")).toHaveCount(0);
  // A press opens it over the page, which stays as it is
  const url = page.url();
  await doc.locator(".disc").click();
  await expect(page.locator(".pk")).toContainText("Telling you it's ready");
  expect(page.url()).toBe(url);
});
