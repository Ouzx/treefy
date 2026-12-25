import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open } from "./open";
import { test } from "./test";

/** The app's frame and the Wizard (ADR-156): what a press, a key and a scroll do there. */
const commit = (key: string) => `commit%3A${process.env[`TREEFY_E2E_${key}`]}`;

test.describe("the Wizard marks a step whole", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /** The steps the side shows done, and the cards of the step open marked. */
  const done = (page: Page) =>
    page.evaluate(() => ({
      steps: document.querySelectorAll(".wi.done").length,
      cards: document.querySelectorAll(".wmain .chg.done").length,
    }));

  for (const [name, mark] of [
    [
      "Mark reviewed, next",
      (page: Page) => page.locator(".wnav .btn.primary").click(),
    ],
    ["Space on the step", (page: Page) => page.keyboard.press("Space")],
    [
      "Enter twice",
      async (page: Page) => {
        await page.keyboard.press("Enter");
        await page.keyboard.press("Enter");
      },
    ],
  ] as const) {
    test(`${name}: the must-read changes of its step too, and Check all still leaves them`, async ({
      page,
    }) => {
      await open(page, `#wizard?entry=${commit("MUST")}&step=0`);
      await expect(
        page.locator(".wmain .chg", { hasText: "must read" })
      ).toHaveCount(2);
      expect(await done(page)).toEqual({ steps: 0, cards: 0 });
      await mark(page);
      await expect.poll(async () => (await done(page)).steps).toBe(1);
      await page.locator(".wli").first().locator(".wi").click();
      await expect.poll(async () => (await done(page)).cards).toBe(2);
      // As it was; then over many steps at once
      await page.locator(".wli").first().locator(".wck").click();
      await expect.poll(async () => (await done(page)).steps).toBe(0);
      await page.locator(".wside .ckall").click();
      await expect(page.locator(".wli").first().locator(".wi")).not.toHaveClass(
        /done/
      );
      await expect(page.locator(".wli").nth(1).locator(".wi")).toHaveClass(
        /done/
      );
      await page.locator(".wside .ckall").click();
      await expect.poll(async () => (await done(page)).steps).toBe(0);
    });
  }
});

const steep = "branch%3Awt%2Fsteep-alarm";
const big = "branch%3Awt%2Fbig";
/** Each page with a pane to read, and that pane. */
const panes = [
  ["Review", () => `#review?entry=${commit("TWO")}`, ".chgpane"],
  ["the Wizard", () => `#wizard?entry=${commit("TWO")}&step=0`, ".wmain"],
  ["Diff", () => `#diff?entry=${commit("WIDE")}`, ".chgpane"],
  ["Files", () => `#files?entry=${big}&file=src%2Fteas.ts`, ".vbody"],
] as const;
/** On the browser's own timers, a card as short as its changes make it. */
const go = (page: Page, hash: string, theme: "light" | "dark" = "dark") =>
  open(page, hash, theme, undefined, undefined, false, {});
const zen = (page: Page) =>
  page.evaluate(() => ({
    away: document.documentElement.classList.contains("zen"),
    head: document.documentElement.dataset.zen,
  }));
/** The pointer over a pane's middle, then notches of the wheel there, a beat apart, and the frame settled. */
async function wheel(page: Page, pane: string, notches: number, dy: number) {
  const r = (await page.locator(pane).first().boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  for (let i = 0; i < notches; i++) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(700);
}

test.describe("a page scrolls to its foot and stays there, the bars folding or not", () => {
  for (const [name, hash, pane] of panes) {
    test(`${name}: with a little left to scroll or much, down by the wheel; nothing read goes back up, not for a frame`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 640 });
      const left = () =>
        page
          .locator(pane)
          .first()
          .evaluate((el) => el.scrollHeight - el.clientHeight);
      let height = 640;
      // What's left to scroll: less than the bars take, about as much, more
      for (const want of [330, 200, 125, 80, 30]) {
        await go(page, hash());
        for (let i = 0; i < 12 && Math.abs((await left()) - want) > 12; i++) {
          height += Math.round(((await left()) - want) * 0.7) || 1;
          await page.setViewportSize({ width: 1440, height });
          await page.waitForTimeout(150);
        }
        expect(Math.abs((await left()) - want), `${want}`).toBeLessThan(20);
        await page.evaluate((css) => {
          const w = globalThis as unknown as { frames: number[] };
          w.frames = [];
          const step = () => {
            const el = document.querySelector(css)!;
            w.frames.push(el.getBoundingClientRect().top - el.scrollTop);
            requestAnimationFrame(step);
          };
          step();
        }, pane);
        await wheel(page, pane, Math.ceil(want / 100) + 2, 100);
        await page.waitForTimeout(500);
        const { back, short } = await page.evaluate((css) => {
          const { frames } = globalThis as unknown as { frames: number[] };
          const el = document.querySelector(css)!;
          return {
            back: Math.max(
              ...frames.slice(1).map((at, i) => at - frames[i]!),
              0
            ),
            short: el.scrollHeight - el.clientHeight - el.scrollTop,
          };
        }, pane);
        expect(short, `${want} left: at its foot`).toBeLessThan(1.5);
        expect(back, `${want} left: back up`).toBeLessThan(2);
      }
    });
  }
});

test.describe("the frame turns by your own scroll alone", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Review: away as you scroll down, its header one line; a little up, the bars are back and the line stays; whole at the top", async ({
    page,
  }) => {
    await go(page, `#review?entry=${commit("MANY")}`);
    expect(await zen(page)).toEqual({ away: false, head: undefined });
    await wheel(page, ".chgpane", 8, 100);
    expect(await zen(page)).toEqual({ away: true, head: "slim" });
    await wheel(page, ".chgpane", 1, -60);
    expect(await zen(page)).toEqual({ away: false, head: "slim" });
    await wheel(page, ".chgpane", 12, -100);
    expect(await zen(page)).toEqual({ away: false, head: undefined });
  });

  test("the Wizard: the next step opens at its top with the bars still away; a scroll up there brings them back", async ({
    page,
  }) => {
    await go(page, `#wizard?entry=${big}&step=0`);
    await wheel(page, ".wmain", 6, 100);
    expect((await zen(page)).away).toBe(true);
    await page.locator(".wnav .btn.primary").click();
    await expect(page.locator(".wcard h2")).toHaveText("Code no node explains");
    await page.waitForTimeout(900);
    expect((await zen(page)).away).toBe(true);
    // By the keys too: back at the step before, from its top
    await page.keyboard.press("KeyW");
    await page.waitForTimeout(900);
    expect(await page.locator(".wmain").evaluate((el) => el.scrollTop)).toBe(0);
    expect((await zen(page)).away).toBe(true);
    await wheel(page, ".wmain", 1, -60);
    expect((await zen(page)).away).toBe(false);
  });

  test("Alt and Z at a pane's foot folds them, and they stay folded; another page opens with them", async ({
    page,
  }) => {
    await go(page, `#wizard?entry=${commit("TWO")}&step=0`);
    await page.locator(".wmain").evaluate((el) => (el.scrollTop = 9999));
    await page.waitForTimeout(900);
    await page.keyboard.press("Alt+KeyZ");
    await page.waitForTimeout(1200);
    expect((await zen(page)).away).toBe(true);
    await page.keyboard.press("Digit4");
    await page.waitForTimeout(700);
    expect(await zen(page)).toEqual({ away: false, head: undefined });
  });
});

test.describe("a press never moves what it's on from under the pointer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /** The controls as wide as their words or as a row, in sight; the pages' own rows, which another part draws, left out. */
  const WIDE =
    "button:not(.ov-row, .ix-main, .hx-c, .bc-i, .prrow, .cpick, .rfi, .mo-main, .mo-pr, .xr)";

  for (const [name, hash, act] of [
    ["the Wizard", `#wizard?entry=${steep}&step=0`, undefined],
    ["its closing step", `#wizard?entry=${steep}&step=9`, undefined],
    ["Overview's frame", "#overview", undefined],
    ["Settings", "#overview", "KeyP"],
    ["Help", "#overview", "F1"],
  ] as const) {
    test(`${name}: each control wider than an icon keeps its edges under a press`, async ({
      page,
    }) => {
      await open(page, hash);
      if (act) {
        await page.keyboard.press(act);
        await page.waitForTimeout(400);
      }
      const root = act
        ? ".modal"
        : name === "Overview's frame"
          ? ".topbar"
          : ".shell";
      const all = await page.locator(`${root} ${WIDE}`).all();
      let seen = 0;
      for (const el of all) {
        const r = await el.boundingBox();
        if (!r || r.width < 48 || r.y < 0 || r.y + r.height > 900) {
          continue;
        }
        const [x, y] = [r.x + 1, r.y + r.height / 2];
        const on = () =>
          el.evaluate(
            (it, at) =>
              !!it.contains(document.elementFromPoint(at[0]!, at[1]!)),
            [x, y]
          );
        await page.mouse.move(x, y);
        if (!(await on())) {
          continue;
        }
        await page.mouse.down();
        await page.waitForTimeout(110);
        const held = await on();
        // Let go elsewhere: no click
        await page.mouse.move(720, 899);
        await page.mouse.up();
        expect(held, (await el.textContent()) ?? "").toBe(true);
        seen++;
      }
      expect(seen).toBeGreaterThan(name === "Overview's frame" ? 6 : 3);
    });
  }

  test("a fold row of the closing step opens at its very edges, left of its arrow too, and its line stays where it is", async ({
    page,
  }) => {
    await open(page, `#wizard?entry=${steep}&step=9`);
    const row = page.locator(".wfold").first();
    const at = (await row.boundingBox())!;
    const line = page.locator(".wfold-h").first();
    let on = false;
    for (const [x, y] of [
      [0.5, 20],
      [6, 1],
      [14, 22],
      [400, 43],
      [at.width - 60, 22],
    ] as const) {
      const was = await line.boundingBox();
      await page.mouse.move(at.x + x, at.y + y);
      await page.mouse.down();
      await page.waitForTimeout(120);
      expect(await line.boundingBox()).toEqual(was);
      await page.mouse.up();
      on = !on;
      await expect(row.locator(".wfold-b"), `${x}, ${y}`).toHaveAttribute(
        "aria-expanded",
        String(on)
      );
    }
    // Its right end is its check's, the edge too
    const check = row.locator(".wfold-c .ck");
    await page.mouse.click(at.x + at.width - 1, at.y + 6);
    await expect(check).toHaveAttribute("aria-pressed", "true");
    await check.click();
    await expect(check).toHaveAttribute("aria-pressed", "false");
  });
});

test.describe("the frame holds what a review needs, and no more", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the top bar: treefy, the project, the change, the search, Refresh, Settings, Help", async ({
    page,
  }) => {
    await open(page, `#wizard?entry=${steep}&step=0`);
    const named = await page
      .locator(".topbar .bar button")
      .evaluateAll((els) =>
        els.map((el) => el.getAttribute("aria-label") ?? el.textContent)
      );
    expect(named).toEqual([
      "treefy, home",
      "Ttea-timer",
      "wt/steep-alarm",
      "Search and run commands",
      "Refresh: fetch every repo, and read the PRs again",
      "Settings",
      "Help",
    ]);
    // The keys whose control went do nothing
    const was = await page.evaluate(() =>
      localStorage.getItem("treefy:settings")
    );
    for (const k of ["KeyL", "Shift+KeyL", "KeyM", "KeyH"]) {
      await page.keyboard.press(k);
    }
    expect(
      await page.evaluate(() => localStorage.getItem("treefy:settings"))
    ).toBe(was);
    await expect(page.locator(":popover-open, .toast")).toHaveCount(0);
  });

  test("Settings: what's left to set, and what an older version kept of the rest changes nothing", async ({
    page,
  }) => {
    await open(page, "#overview", "dark", undefined, undefined, true, {
      centered: true,
      autoZen: false,
      squeeze: false,
      showKeys: true,
      space: 0.8,
      indent: 2,
      minimapSize: "xl",
    });
    expect(
      await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        return [
          document.documentElement.className,
          ...["--space", "--indent", "--mmw"].map((v) =>
            css.getPropertyValue(v)
          ),
        ];
      })
    ).toEqual(["", "1.3", "1.25", "14px"]);
    await page.keyboard.press("KeyP");
    await expect(page.locator(".sbody2 .srow .sl")).toHaveText([
      "Theme",
      "Colors",
      "Size",
      "Lines around a change",
      "Minimap",
      "Text size",
      "Tab width",
      "Wrap long lines",
      "Session tab",
      "Send my verdict to GitHub",
      "Mark files Viewed on GitHub",
      "Chime when you check",
      "Record how I use treefy",
      "Settings",
    ]);
  });

  test("Help opens on a review's keys beside the marks it meets, whole with no scroll; the box has no command for what went", async ({
    page,
  }) => {
    await open(page, "#overview");
    await page.keyboard.press("F1");
    const start = page.locator(".hstart");
    await expect(start.locator(".krow")).toHaveCount(13);
    await expect(start).toContainText("Reviewed, and on to the next");
    await expect(start.locator(".dk").first()).toContainText("Your review");
    expect(
      await start.evaluate((el) => el.scrollHeight - el.clientHeight)
    ).toBeLessThan(2);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+Shift+KeyP");
    const rows = await page.locator(".palette .pi .pl").allTextContents();
    expect(rows.join("\n")).not.toMatch(/chime|center|shortcut/i);
    // Talk to your agent opens its window, whatever is on screen
    await page
      .locator(".palette .pi", { hasText: "Talk to your agent" })
      .click();
    await expect(page.locator(".dock")).toBeVisible();
  });
});

test.describe("the side the keys act on, in a neon light", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /** How bright each side's light is. */
  const lights = (page: Page) =>
    page
      .locator(".wizard")
      .evaluate((el) =>
        (["::before", "::after"] as const).map((x) =>
          Number(getComputedStyle(el, x).opacity)
        )
      );

  for (const motion of ["no-preference", "reduce"] as const) {
    test(`${motion === "reduce" ? "with less motion, at once" : "bright as it comes on, then a glow"}; a press puts it out`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await go(page, `#wizard?entry=${steep}&step=0`);
      expect((await lights(page)).map((x) => x || 0)).not.toContain(0.32);
      await page.keyboard.press("KeyD");
      if (motion === "no-preference") {
        await expect
          .poll(async () => (await lights(page))[1], { intervals: [30] })
          .toBeGreaterThan(0.9);
      }
      await page.waitForTimeout(motion === "reduce" ? 60 : 1300);
      expect(await lights(page)).toEqual([0, 0.32]);
      await page.keyboard.press("KeyA");
      await page.waitForTimeout(motion === "reduce" ? 60 : 1400);
      expect(await lights(page)).toEqual([0.32, 0]);
      // It takes no press, and a press puts it out
      await page.locator(".wmain .chg .ch").first().click();
      await expect(page.locator("html")).not.toHaveClass(/keyed/);
    });
  }
});

test.describe("glass on what's stuck, an icon that answers the pointer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a card's bar blurs what goes by under it only while it's stuck; solid where the system asks for less transparency", async ({
    page,
  }) => {
    await go(page, `#diff?entry=${big}`);
    const glass = () =>
      page
        .locator(".chg > .ch")
        .first()
        .evaluate((el) => [
          getComputedStyle(el, "::before").backdropFilter,
          getComputedStyle(el).backgroundColor,
        ]);
    expect((await glass())[0]).toBe("none");
    await wheel(page, ".chgpane", 6, 100);
    expect((await glass())[0]).toMatch(/^blur/);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
    });
    await expect
      .poll(async () => (await glass()).join(" "))
      .toMatch(/^none rgb\(/);
  });

  test("the icon under the pointer takes its pose and goes back; none with less motion, and none in a list's rows", async ({
    page,
  }) => {
    await go(page, `#diff?entry=${steep}`);
    const gear = page.locator('.topbar [aria-label="Settings"]');
    const pose = () =>
      gear.locator("svg").evaluate((el) => getComputedStyle(el).transform);
    expect(await pose()).toBe("none");
    await gear.hover();
    // 60 degrees round
    await expect.poll(pose).toMatch(/^matrix\(0\.5, 0\.866/);
    await page.mouse.move(700, 500);
    await expect.poll(pose).toMatch(/none|matrix\(1, 0, 0, 1, 0, 0\)/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gear.hover();
    await page.waitForTimeout(100);
    expect(await pose()).toBe("none");
    // A list's rows stay still
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const row = page.locator(".filespane .xr").last();
    await row.hover();
    await page.waitForTimeout(400);
    expect(
      await row
        .locator("svg")
        .evaluateAll((els) =>
          els.map((el) => getComputedStyle(el).transform).join("")
        )
    ).toMatch(/^(none)+$/);
  });
});

test.describe("the Wizard keeps you in it", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("one counter, and no second pair of arrows; with no tour, a quiet button each to ask for one", async ({
    page,
  }) => {
    await open(page, `#wizard?entry=${commit("MUST")}&step=0`);
    await expect(page.locator(".wizard .ring")).toHaveCount(1);
    await expect(page.locator(".wizard")).not.toContainText(/step 1 of/i);
    await expect(
      page.locator(".wizard").getByRole("button", { name: /next step/i })
    ).toHaveCount(0);
    await expect(page.locator(".wasks button")).toHaveText([
      "Ask for a tour",
      "Ask for a pre-review",
    ]);
  });

  test("a node of its flow pressed says what it says right there; pressed again, or Esc, all is where it was", async ({
    page,
  }) => {
    await open(page, `#wizard?entry=${commit("MUST")}&step=0`);
    const at = page.url();
    const root = page.locator(".wctx .grp").first();
    const card = page
      .locator(".wmain > .wcard > .chglist, .wmain .chg")
      .first();
    const was = await card.boundingBox();
    await root.click();
    await expect(page.locator(".wlook")).toContainText("the tea picked");
    const where = (await root.boundingBox())!;
    await root.click();
    await expect(page.locator(".wlook")).toHaveCount(0);
    expect(await card.boundingBox()).toEqual(was);
    expect(await root.boundingBox()).toEqual(where);
    await root.click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".wlook")).toHaveCount(0);
    expect(page.url()).toBe(at);
  });
});
