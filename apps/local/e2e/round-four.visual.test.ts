import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open } from "./open";
import { test } from "./test";

// The fourth round of the calm app (ADR-171): each page of a change keeps its place, and what's picked on one opens on the others

const STEEP = "entry=branch%3Awt%2Fsteep-alarm";
const BIG = "entry=branch%3Awt%2Fbig";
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

/** What a check left the other way, in the corner. */
const leftover = (page: Page) => page.locator(".leftover");

test("Diff: a press beside a check checks its card where it is, another picked till then, and says what's left above", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  const cards = page.locator(".chgpane .chg[data-hunk]");
  const many = await cards.count();
  await cards.first().locator(".ch").first().click();
  const last = cards.last();
  await last.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const y = await top(page, ".diffpanes > .chgpane");
  const zone = (await last.locator(".chz").boundingBox())!;
  await page.mouse.click(zone.x + zone.width - 4, zone.y + zone.height / 2);
  await expect(last).toHaveClass(/done/);
  await expect(leftover(page)).toHaveText(`${many - 1} left above`);
  await page.waitForTimeout(400);
  expect(Math.abs((await top(page, ".diffpanes > .chgpane")) - y)).toBeLessThan(
    3
  );
});

test("Diff: a key checks and the page stays at the lowest, and says what's left above; from there it goes on down", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  const cards = page.locator(".chgpane .chg[data-hunk]");
  const many = await cards.count();
  expect(many).toBeGreaterThan(1);
  await cards.last().locator(".ch").first().click();
  await page.waitForTimeout(500);
  const was = await at(page);
  await page.keyboard.press("Space");
  await page.waitForTimeout(600);
  expect(await at(page)).toEqual(was);
  await expect(leftover(page)).toHaveText(`${many - 1} left above`);
  await leftover(page).click();
  await page.waitForTimeout(600);
  expect(await at(page)).not.toEqual(was);
  await expect(leftover(page)).toHaveCount(0);
  // From there, a key goes on to the next below
  const first = await at(page);
  await page.keyboard.press("Space");
  await page.waitForTimeout(500);
  if (many > 2) {
    expect(await at(page)).not.toEqual(first);
  }
});

test("Review: the lowest node checked stays, by a press and by a key", async ({
  page,
}) => {
  await start(page, `#review?${STEEP}`);
  const rows = page.locator(".flowpane .onerow[data-key]");
  // Down the walk to its last node
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("s");
  }
  await page.waitForTimeout(700);
  await expect(rows.first()).toBeVisible();
  const was = await at(page);
  await page.keyboard.press("Space");
  await page.waitForTimeout(700);
  const now = await at(page);
  expect({ doc: now.doc, node: now.node }).toEqual({
    doc: was.doc,
    node: was.node,
  });
  await expect(leftover(page)).toHaveText(/^\d+ left above$/);
  await leftover(page).click();
  await page.waitForTimeout(700);
  expect(await at(page)).not.toEqual(now);
});

test("the Wizard: the last step done stays there, and says how many are left above", async ({
  page,
}) => {
  await start(page, `#wizard?${STEEP}`);
  const steps = page.locator(".wlist .wi");
  const many = await steps.count();
  await steps.last().click();
  await page.keyboard.press("Space");
  await page.waitForTimeout(500);
  expect((await at(page)).step).toBe(String(many - 1));
  await expect(leftover(page)).toHaveText(`${many - 1} left above`);
  await leftover(page).click();
  await page.waitForTimeout(400);
  expect((await at(page)).step).toBe("0");
});

test("the right-click's menu opens the line on the other two pages, and Back is where it was", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(600);
  const was = await at(page);
  const y = await top(page, ".diffpanes > .chgpane");
  const row = page.locator(".chgpane .cl.add[data-line]").last();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const y2 = await top(page, ".diffpanes > .chgpane");
  expect(y2).toBeGreaterThanOrEqual(y);
  const line = await row.getAttribute("data-line");
  for (const [name, main] of [
    ["Review", ".chgpane"],
    ["Wizard", ".wmain"],
  ] as const) {
    await row.click({ button: "right" });
    await expect(page.locator(".mmenu")).not.toContainText("Open in Diff");
    await page
      .locator(".mmenu")
      .getByRole("button", { name: `Open in ${name}` })
      .click();
    await expect(page.locator(`${main} .cl.flash`).first()).toHaveAttribute(
      "data-line",
      line!
    );
    await expect(page.locator(`${main} .cl.flash`).first()).toBeInViewport();
    await page.waitForTimeout(300);
    await page.keyboard.press("Alt+ArrowLeft");
    await page.waitForTimeout(800);
    expect(await at(page)).toEqual(was);
    expect(
      Math.abs((await top(page, ".diffpanes > .chgpane")) - y2)
    ).toBeLessThan(3);
  }
});

test("Files is one of the menu's pages: from Diff at the line, on its side, and from there back to the others, where the change has the file", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  const menu = page.locator(".mmenu");
  const item = (name: string) => menu.getByRole("button", { name });
  const rows = page.locator(".vbody .fl.target");
  for (const [css, side, says] of [
    [".chgpane .cl.add[data-line]", "head", "after the change"],
    [".chgpane .cl.del", "base", "before the change"],
  ] as const) {
    const row = page.locator(css).last();
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const [was, y] = [await at(page), await top(page, ".diffpanes > .chgpane")];
    const text = await row.locator(".src").textContent();
    await row.click({ button: "right" });
    // The one goes to the page, the other stays on this one, and each says so
    const n = await row.locator(".ln:not(:empty)").first().textContent();
    await expect(item(`Peek at the file, line ${n}`)).toHaveCount(1);
    await item("Open in Files").click();
    await expect(rows).toHaveCount(1);
    await expect(rows.locator(".src")).toHaveText(text!);
    expect(await at(page)).toMatchObject({ side, view: "files" });
    await expect(page.locator(".split2")).toContainText(says);
    // And from Files to the line on each of the others, Back in Files as it was
    const there = await at(page);
    for (const name of ["Diff", "Review", "Wizard"]) {
      await rows.click({ button: "right" });
      await expect(item("Open in Files")).toHaveCount(0);
      await item(`Open in ${name}`).click();
      const lit = page.locator("main .cl.flash").first();
      await expect(lit.locator(".src")).toHaveText(text!);
      expect((await at(page)).view).toBe(name.toLowerCase());
      await page.waitForTimeout(300);
      await page.keyboard.press("Alt+ArrowLeft");
      await expect(rows).toHaveCount(1);
      expect(await at(page)).toEqual(there);
    }
    await page.keyboard.press("Alt+ArrowLeft");
    await page.waitForTimeout(800);
    expect(await at(page)).toEqual(was);
    expect(
      Math.abs((await top(page, ".diffpanes > .chgpane")) - y)
    ).toBeLessThan(3);
  }
});

test("a right-click as Files is still put back in its place, after Back: the menu stays as the app scrolls, and goes as you do", async ({
  page,
}) => {
  await start(
    page,
    `#files?${BIG}&file=src%2Fmeta%2Fsnapshot.json&line=900&side=head`
  );
  const row = page.locator(".vbody .fl.target");
  await expect(row).toBeVisible();
  const y = await top(page, ".vbody");
  expect(y).toBeGreaterThan(0);
  await tab(page, "Diff");
  await expect(row).toHaveCount(0);
  // As soon as a line of it is drawn, the pane's scroll to its place still to be told: a busy machine has a right-click there
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      const el = document.querySelector(".vbody .fl .src");
      if (el) {
        seen.disconnect();
        document.addEventListener(
          "scroll",
          () => Object.assign(window, { scrolled: true }),
          { capture: true, once: true }
        );
        el.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: 700,
            clientY: 300,
          })
        );
      }
    });
    seen.observe(document, { childList: true, subtree: true });
  });
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(() => top(page, ".vbody")).toBe(y);
  expect(
    await page.evaluate(
      () => (window as unknown as { scrolled?: boolean }).scrolled
    )
  ).toBe(true);
  await page.waitForTimeout(300);
  const menu = page.locator(".mmenu");
  await expect(
    menu.getByRole("button", { name: "Open in Review" })
  ).toBeVisible();
  await page.mouse.move(700, 250);
  await page.mouse.wheel(0, 200);
  await expect(menu).toHaveCount(0);
});

test("Files opened from a change with no file asked for has the change's first file, on the side that has it", async ({
  page,
}) => {
  await start(page, `#files?${STEEP}`);
  const after = page.locator(".split2").getByText("after the change");
  await expect(after).toBeVisible();
  await expect(page.locator(".vbody .fl").first()).toBeVisible();
  // A press that stays on the file stays on its side: a symbol of its outline, then one of the breadcrumb's menu, and Back
  await page.setViewportSize({ width: 1280, height: 300 });
  await page.locator(".vside .ol-b").last().click();
  await expect.poll(async () => (await at(page)).symbol).toBeTruthy();
  await expect(after).toBeVisible();
  await page.locator(".bc-i.sym").last().click();
  await page.locator(".menu .mi").first().click();
  await expect(page.locator(".bc-i.sym")).toBeVisible();
  await expect(after).toBeVisible();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(async () => (await at(page)).symbol).toBeFalsy();
  await expect(after).toBeVisible();
});

test("in Files, a file the change leaves alone has no way to its pages", async ({
  page,
}) => {
  await start(page, `#files?${STEEP}&file=src%2Fteas.ts`);
  await page.locator(".vbody .fl").first().click({ button: "right" });
  const menu = page.locator(".mmenu");
  await expect(menu).toContainText("Go to line 1");
  await expect(menu).not.toContainText("Open in ");
  await page.keyboard.press("Escape");
  await page
    .locator('.xtree [data-path="src/timer.ts"]')
    .click({ button: "right" });
  await expect(menu).toContainText("Open in Diff");
  // Asked for while the change is still being read, they come with it
  let go = () => {};
  const read = new Promise<void>((done) => (go = done));
  await page.route(/\/api\/review\?/, async (route) => {
    await read;
    await route.continue();
  });
  await page.reload();
  await page
    .locator('.xtree [data-path="src/timer.ts"]')
    .click({ button: "right" });
  await expect(menu).toContainText("Open the file");
  await expect(menu).not.toContainText("Open in ");
  go();
  await expect(menu).toContainText("Open in Diff");
});

test("Explain here: the node's words in a card beside the line, with Diff as it was under it", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  const row = page.locator(".chgpane .cl.add[data-line]").last();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const [was, y] = [await at(page), await top(page, ".diffpanes > .chgpane")];
  const explain = page
    .locator(".mmenu")
    .getByRole("button", { name: "Explain here" });
  await row.click({ button: "right" });
  await explain.click();
  const card = page.locator(".pk");
  await expect(card.locator(".pk-doc h3")).not.toBeEmpty();
  await expect(card).toBeInViewport();
  const [r, c] = [(await row.boundingBox())!, (await card.boundingBox())!];
  expect(c.y >= r.y + r.height - 1 || c.y + c.height <= r.y + 1).toBe(true);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  expect(await at(page)).toEqual(was);
  expect(await top(page, ".diffpanes > .chgpane")).toBe(y);
  // Review has the words on the page already
  await start(page, `#review?${STEEP}`);
  await page
    .locator(".chgpane .cl.add[data-line]")
    .first()
    .click({ button: "right" });
  await expect(page.locator(".mmenu")).toContainText("Open in Diff");
  await expect(explain).toHaveCount(0);
});

for (const how of ["reload", "Back"]) {
  test(`a ${how} picks nothing: what you only scrolled to in Review leaves the Wizard at its step`, async ({
    page,
  }) => {
    const entry = "entry=branch:wt/order-again";
    const { origin, searchParams } = new URL(process.env.TREEFY_E2E_URL!);
    await page.request.post(`${origin}/api/projects`, {
      data: { path: process.env.TREEFY_E2E_BAKEHOUSE },
      headers: { authorization: `Bearer ${searchParams.get("key")}`, origin },
    });
    await open(page, `#wizard?${entry}`, "dark", "bakehouse", undefined, false);
    await page.locator(".wlist .wi").first().click();
    await page.waitForTimeout(400);
    expect((await at(page)).step).toBe("0");
    await page.keyboard.press("2");
    await page.waitForTimeout(900);
    await page.mouse.move(900, 500);
    await page.mouse.wheel(0, 2500);
    await page.waitForTimeout(900);
    if (how === "reload") {
      await page.reload();
    } else {
      await page.keyboard.press("7");
      await page.waitForTimeout(700);
      await page.keyboard.press("Alt+ArrowLeft");
    }
    await page.waitForTimeout(1500);
    await page.keyboard.press("3");
    await page.waitForTimeout(900);
    expect((await at(page)).step).toBe("0");
  });
}

test("two windows on different changes each keep their pages", async ({
  page,
}) => {
  await start(page, `#overview?${STEEP}`);
  const other = await page.context().newPage();
  await other.goto(`${process.env.TREEFY_E2E_URL!}#diff?${TWO()}`);
  await other.locator(".chg").first().waitFor();
  await other.keyboard.press("1");
  await other.waitForTimeout(500);
  await page.goto(page.url().replace(/#.*$/, `#wizard?${STEEP}`));
  await page.locator(".wlist .wi").nth(2).click();
  await page.waitForTimeout(400);
  await page.keyboard.press("1");
  await page.waitForTimeout(400);
  await other.keyboard.press("4");
  await other.waitForTimeout(400);
  await other.keyboard.press("1");
  await other.waitForTimeout(400);
  await page.reload();
  await page.waitForTimeout(1200);
  await page.keyboard.press("3");
  await page.waitForTimeout(900);
  expect((await at(page)).step).toBe("2");
});

test("the right-click's menu is whole in the window, however low it's asked for", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await start(page, `#diff?${STEEP}`);
  // One no node explains, which says why under an entry, brought to the pane's foot
  const row = page
    .locator('.chg[data-hunk^="src/log.ts"] .cl[data-line]')
    .first();
  await row.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await page.waitForTimeout(400);
  const box = (await row.boundingBox())!;
  expect(box.y).toBeGreaterThan(600);
  await row.click({ button: "right" });
  const menu = (await page.locator(".mmenu").boundingBox())!;
  expect(menu.y + menu.height).toBeLessThanOrEqual(900);
  await expect(page.locator(".mmenu")).toContainText("No node explains it");
});

test("the Lab: each setting does what it says, and none is on at first", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const look = (more: Record<string, unknown>, hash = `#diff?${STEEP}`) =>
    open(page, hash, "dark", undefined, undefined, false, more);
  const cards = page.locator(".chgpane .chg[data-hunk]");
  const first = cards.first();
  const zone = async () => {
    const [z, f] = [
      (await first.locator(".chz").boundingBox())!,
      (await first.locator(".fp").boundingBox())!,
    ];
    return z.x < f.x ? "left" : "right";
  };
  const size = () =>
    page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      return ["--row", "--indent", "--mmw"].map((x) => css.getPropertyValue(x));
    });
  await look({});
  expect(await zone()).toBe("right");
  expect(await size()).toEqual(["27px", "1.25", "14px"]);
  const wide = (await first.boundingBox())!.width;
  expect(
    await page
      .locator(".syncb, .lk-at")
      .last()
      .evaluate((el) => getComputedStyle(el, "::after").content)
  ).toBe("none");

  await look({
    check: "left",
    space: 1,
    indent: 2,
    minimapSize: "xl",
    centered: true,
    showKeys: true,
    fold: false,
    advance: false,
  });
  expect(await zone()).toBe("left");
  expect(await size()).toEqual(["21px", "2", "32px"]);
  expect((await first.boundingBox())!.width).toBeLessThan(wide);
  await expect(page.locator(".lk-at")).toHaveAttribute("data-cap", "P");
  // A check by a key marks alone, and what's marked stays open
  await page.keyboard.press("s");
  await page.keyboard.press("s");
  await page.waitForTimeout(400);
  const was = await at(page);
  await page.keyboard.press("Space");
  await page.waitForTimeout(500);
  expect(await at(page)).toEqual(was);
  await expect(page.locator(".chg.sel")).toHaveClass(/done.*open/);

  // A file changed in two places far apart: one card, or with Split one each, checked on its own
  const two = `#diff?${TWO()}`;
  await look({}, two);
  await expect(cards).toHaveCount(1);
  await look({ split: true, advance: false }, two);
  await expect(cards).toHaveCount(2);
  await cards.nth(1).locator(".chz").click();
  await expect(cards.nth(1)).toHaveClass(/done/);
  await expect(cards.first()).not.toHaveClass(/done/);

  await look({ doubleSpace: true, split: true });
  await page.keyboard.press("s");
  const sel = page.locator(".chg.sel");
  const key = await sel.getAttribute("data-hunk");
  const it = page.locator(`.chg[data-hunk]`).first();
  const done = () => it.evaluate((el) => el.classList.contains("done"));
  expect(key).toBeTruthy();
  const before = await done();
  await page.keyboard.press("Space");
  await expect(page.locator(".toast")).toContainText("Double Space is on");
  expect(await done()).toBe(before);
});

test("the session's tab and its window are dragged to a side and a height, and stay there; a small move is a press", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const more = { lines: "whole", minimap: "on" };
  await open(
    page,
    `#review?${STEEP}`,
    "dark",
    undefined,
    undefined,
    false,
    more
  );
  const tab = page.locator(".edgetab");
  const dock = page.locator(".dock");
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(...from);
    await page.waitForTimeout(400);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 8 });
    await page.mouse.up();
    await page.mouse.move(700, 880);
    await page.waitForTimeout(700);
  };
  const box = async (css: string) => (await page.locator(css).boundingBox())!;
  // What shows of it, from the scrollbar's room to the cards and their minimaps
  const clear = async (css: string) => {
    const at = await box(css);
    const maps = await page
      .locator(".minimap.on canvas")
      .evaluateAll((all) =>
        all.map((x) => x.getBoundingClientRect()).map((r) => [r.left, r.right])
      );
    return { at, maps: maps as [number, number][] };
  };

  await drag([6, 450], [1300, 250]);
  await expect(dock).toHaveCount(0);
  await expect(tab).toHaveClass(/right/);
  const t = await clear(".edgetab");
  expect(Math.round(t.at.y + t.at.height / 2)).toBeCloseTo(250, -1);
  // Its shown end: 14 px, against the edge
  expect(t.maps.length).toBeGreaterThan(0);
  for (const [, right] of t.maps) {
    expect(right).toBeLessThanOrEqual(1440 - 14);
  }
  // There again after a reload, and a press that slips a little opens it
  await page.reload();
  await expect(tab).toHaveClass(/right/);
  await page.waitForTimeout(1200);
  // Where it is, clear of the pane's scrollbar's room
  const { x } = await box(".edgetab");
  await page.mouse.move(x + 7, 250);
  await page.waitForTimeout(400);
  await page.mouse.down();
  await page.mouse.move(x + 4, 252);
  await page.mouse.up();
  await expect(dock).toBeVisible();
  await page.waitForTimeout(1200);
  const w = await clear(".dock");
  for (const [left] of w.maps) {
    expect(w.at.x + w.at.width).toBeLessThanOrEqual(left);
  }
  expect(w.at.y).toBeGreaterThanOrEqual(8);
  // By its head, back to the left, lower down; its buttons are still pressed
  await drag([w.at.x + 200, w.at.y + 20], [260, 500]);
  await expect(dock).toBeVisible();
  await expect(dock).toHaveClass(/left/);
  expect((await box(".dock")).x).toBe(16);
  await dock.getByRole("button", { name: "Fold the review session" }).click();
  await expect(dock).toHaveCount(0);
  await expect(tab).toHaveClass(/left/);
  // The message at its left folds it too, by a press or a key; held and moved, it drags the window as the rest of the head does
  const fold = dock.getByRole("button", { name: "Fold the window away" });
  await page.keyboard.press("t");
  await page.waitForTimeout(700);
  const m = (await fold.boundingBox())!;
  await drag([m.x + 16, m.y + 16], [1300, 300]);
  await expect(dock).toHaveClass(/right/);
  await fold.click();
  await expect(dock).toHaveCount(0);
  await page.keyboard.press("t");
  await fold.press("Enter");
  await expect(dock).toHaveCount(0);
});

/** How many parts of an element's icons are moving. */
const playing = (page: Page, css: string) =>
  page
    .locator(css)
    .first()
    .evaluate(
      (el) =>
        [...el.querySelectorAll("svg[data-i]")]
          .flatMap((x) => x.getAnimations({ subtree: true }))
          .filter(
            (a) => a.playState !== "finished" && !(a instanceof CSSTransition)
          ).length
    );

test("an icon plays once as the pointer comes onto its control, to its end though it leaves; so by Tab, in a tab, a button, a menu and the settings", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  const once = async (css: string) => {
    await page.locator(css).first().hover();
    expect(await playing(page, css), css).toBeGreaterThan(0);
    // Still under the pointer, it's over
    await expect.poll(() => playing(page, css)).toBe(0);
    await page.waitForTimeout(150);
    expect(await playing(page, css), css).toBe(0);
  };
  for (const name of ["Overview", "Review", "Wizard", "Diff", "PRs", "Files"]) {
    await once(`.tabs [aria-label="${name}"]`);
  }
  await once('[aria-label="Settings"]');
  await once(".search");
  // Left at once, it goes on to its end
  const help = '.topbar [aria-label="Help"]';
  await page.locator(help).hover();
  await page.mouse.move(700, 600);
  expect(await playing(page, help)).toBeGreaterThan(0);
  await expect.poll(() => playing(page, help)).toBe(0);
  await page.locator('[aria-label="Settings"]').focus();
  await page.keyboard.press("Tab");
  expect(await playing(page, help)).toBeGreaterThan(0);
  await page
    .locator(".chgpane .cl.add[data-line]")
    .first()
    .click({ button: "right" });
  await once(".mmenu button:has-text('Copy where it is')");
  await page.keyboard.press("Escape");
  await page.keyboard.press("p");
  await once(".snav-i:nth-of-type(2)");
});

test("no icon moves at rest, nor with Reduce motion, nor one that only tells; and one turning while it works goes on with that", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  await page.mouse.move(700, 880);
  const all = () =>
    page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) =>
            (a.effect as KeyframeEffect | null)?.target?.closest("svg[data-i]")
          ).length
    );
  await expect.poll(all).toBe(0);
  // The check of a row that's picked says so, and stands
  await page.keyboard.press("Shift+KeyF");
  const row = ".menu .nrow.on";
  await page.locator(".menu .nrow").first().click();
  await page.mouse.move(700, 880);
  // It's drawn as it's picked, and that's over first
  await page.waitForTimeout(600);
  await page.locator(row).first().hover();
  expect(await playing(page, row)).toBe(0);
  await page.keyboard.press("Escape");
  await page.locator(".syncb").evaluate((el) => {
    el.classList.add("busy");
  });
  await page.locator(".syncb").hover();
  expect(await playing(page, ".syncb")).toBe(1);
  const stands = async () => {
    for (const name of ["Docs", "Settings"]) {
      await page.getByRole("button", { name, exact: true }).hover();
      expect(await all()).toBe(0);
    }
  };
  // By the app's own setting, then the system's
  await open(page, "#overview", "dark", undefined, undefined, false, {
    still: true,
  });
  await stands();
  await start(page, "#overview");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await stands();
});

test("a PR, a branch or a commit named in an agent's words opens a small card in place; only a way in the card leaves the page", async ({
  page,
}) => {
  await page.route(/\/api\/prs\?(?!.*inside=1)/, async (route) => {
    const r = await route.fetch();
    if (r.status() !== 200) {
      return route.fulfill({ response: r });
    }
    const g = (await r.json()) as { source: string; prs: { head: string }[] };
    g.source = "github";
    g.prs = g.prs.map((p) =>
      p.head === "wt/big"
        ? {
            ...p,
            id: "pr:14",
            number: 14,
            state: "open",
            title: "A record of every cup",
            url: "https://example.com/14",
          }
        : p
    );
    await route.fulfill({ response: r, json: g });
  });
  await page.route(/\/api\/tour\?/, (r) =>
    r.fulfill({
      json: {
        entry: "branch:wt/steep-alarm",
        title: "A reminder",
        intro: `On pr#14, as branch#wt/big has it, since commit#${process.env.TREEFY_E2E_TWO!.slice(0, 10)}; #14 too, and never #99.`,
        steps: [{ title: "The timer", at: { file: "src/timer.ts" }, text: "" }],
        written: "2026-12-01T10:00:00Z",
      },
    })
  );
  await start(page, `#wizard?${STEEP}`);
  const chips = page.locator(".whead .s-chip");
  const card = page.locator(".pk");
  await expect(chips).toHaveText(["pr#14", "branch#wt/big", /^commit#/, "#14"]);
  const was = await at(page);
  for (const [i, says] of [
    [0, "A record of every cup"],
    [1, "A record of every cup"],
    [2, "in "],
    [3, "A record of every cup"],
  ] as const) {
    await chips.nth(i).click();
    await expect(card).toContainText(says);
    await expect(card.locator(".num").first()).toContainText("+");
    expect(await at(page)).toEqual(was);
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  }
  await chips.first().click();
  await card.getByRole("button", { name: "Review it" }).click();
  await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Fbig/);
});

test("a note half written in the session's window is whole after a reload, on another change too, and says which it's for", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  const dock = page.locator(".dock");
  const line = page.locator(".chgpane .cl.add .src").last();
  await line.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await line.click({ button: "right" });
  await page
    .locator(".mmenu button", { hasText: "Add to the review session" })
    .click();
  await page.keyboard.press("F4");
  await expect(dock.locator(".dchip")).toHaveCount(1);
  await dock.getByRole("button", { name: "Must-fix" }).click();
  await dock.getByLabel("Your note").fill("Ring it once");
  await page.goto(page.url().replace(/#.*/, `#diff?${BIG}`));
  await page.reload();
  await expect(dock.locator(".dchip")).toHaveCount(1);
  await expect(dock.getByLabel("Your note")).toHaveValue("Ring it once");
  await expect(dock.getByRole("button", { name: "Must-fix" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(dock.locator(".dockto")).toHaveText(
    "For wt/steep-alarm, where you began it"
  );
  await expect(dock).toHaveScreenshot("draft-elsewhere.png");
  const saved = page.waitForRequest(
    (r) => r.method() === "POST" && /\/api\/notes\?/.test(r.url())
  );
  await dock.getByLabel("Your note").press("Enter");
  expect((await saved).postDataJSON()).toMatchObject({
    entry: "branch:wt/steep-alarm",
    kind: "must-fix",
    text: "Ring it once",
  });
  await expect(dock.locator(".dockto")).toHaveCount(0);
});

test("your notes not read: the window says so, no verdict is given, and the next press asks for them again", async ({
  page,
}) => {
  await page.route(/\/api\/sessions\?/, (r) =>
    r.fulfill({ status: 500, json: { error: "the store is locked" } })
  );
  await start(page, `#review?${STEEP}`);
  await page.keyboard.press("KeyT");
  const says = page.locator(".dockempty");
  await expect(says).toHaveText("Your notes couldn’t be read · Try again");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator(".toast")).toContainText(
    "Your notes couldn't be read: no verdict till they are"
  );
  await page.unroute(/\/api\/sessions\?/);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator(".toast").last()).toContainText("files not read");
});

test("Request changes on PRs in two repos asks with each one's own words, and posts each its own", async ({
  page,
}) => {
  await page.route(/\/api\/review\?/, async (route) => {
    const r = await route.fetch();
    if (r.status() !== 200) {
      return route.fulfill({ response: r });
    }
    const json = await r.json();
    const [own] = json.repos;
    json.repos.push({ ...own, path: "web" });
    await route.fulfill({ response: r, json });
  });
  const sha = "a".repeat(40);
  const pr = (repo: string, number: number) => ({
    ...(repo && { repo }),
    id: repo ? `pr:${repo}:${number}` : `pr:${number}`,
    number,
    title: `The reminder${repo && " on the page"}`,
    state: "open",
    base: "main",
    head: "wt/steep-alarm",
    entry: "branch:wt/steep-alarm",
    author: "sam",
    created: "2026-11-28T10:00:00Z",
    files: [],
    refs: [],
    sha,
    tip: sha,
  });
  await page.route(/\/api\/prs\?/, async (route) => {
    const g = (repo: string, n: number) => ({
      ...(repo && { repo }),
      base: "main",
      source: "github",
      prs: [pr(repo, n)],
    });
    const inside = route.request().url().includes("inside=1");
    await route.fulfill({ json: inside ? [g("web", 3)] : g("", 7) });
  });
  const posted: [string | null, unknown][] = [];
  await page.route(/\/api\/prs\/review\?/, async (route) => {
    const q = new URL(route.request().url()).searchParams;
    posted.push([q.get("repo"), route.request().postDataJSON().body]);
    await route.fulfill({ json: {} });
  });
  const note = (id: string, file: string, text: string) => ({
    id,
    session: "s1",
    entry: "branch:wt/steep-alarm",
    kind: "must-fix",
    created: `2026-11-30T10:00:0${id}Z`,
    at: { file, lines: [4, 6] },
    text,
  });
  const notes = [
    note("1", "src/timer.ts", "Ring it once"),
    note("2", "web/tea.ts", "Say the tea's name"),
  ];
  await page.route(/\/api\/sessions\?/, (r) =>
    r.fulfill({ json: { active: "s1", sessions: [], asked: [] } })
  );
  await page.route(/\/api\/notes\?/, (r) => r.fulfill({ json: notes }));
  await start(page, `#review?${STEEP}`);
  await page.keyboard.press("Shift+KeyR");
  await page.keyboard.press("Escape");
  const ask = page.getByRole("alertdialog");
  await expect(ask.locator("textarea")).toHaveCount(2);
  await expect(ask.locator("label b")).toHaveText(["tea-timer #7", "web #3"]);
  await expect(ask.locator("textarea").nth(1)).toHaveValue(
    "- `tea.ts:4-6`: Say the tea's name"
  );
  await expect(page).toHaveScreenshot("verdict-two-repos.png");
  await ask.getByRole("button", { name: "Post to GitHub" }).click();
  await expect(page.locator(".toast").last()).toContainText("web #3");
  expect(posted).toEqual([
    [null, "- `src/timer.ts:4-6`: Ring it once"],
    ["web", "- `tea.ts:4-6`: Say the tea's name"],
  ]);
});
