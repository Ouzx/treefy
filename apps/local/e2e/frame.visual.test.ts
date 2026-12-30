import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { savePrereview } from "../shared/notes";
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
      await expect(page.locator(".wmain .chg")).toHaveCount(2);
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
/** The title of the node picked, on Review's page. */
const picked = ".blk[data-on] .onetitle > :is(h2, h3)";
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

/** A commit of the agent's on wt/big, checked out in the sample, taken back once the test is done with it. */
async function committed(
  edits: Record<string, (text: string) => string>,
  then: () => Promise<void>
) {
  const repo = join(process.env.TREEFY_E2E_TEAPOT!, "../tea-timer");
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      // prettier-ignore
      ["-C", repo, "-c", "user.name=Sample", "-c", "user.email=sample@example.com", ...args],
      { encoding: "utf-8" }
    ).trim();
  const was = git("rev-parse", "HEAD");
  try {
    for (const [path, edit] of Object.entries(edits)) {
      const at = join(repo, path);
      writeFileSync(at, edit(readFileSync(at, "utf-8")));
    }
    git("commit", "-qam", "feat: a warm pot first");
    await then();
  } finally {
    git("reset", "-q", "--hard", was);
    // Read again by the server before the next test on it opens: else its page starts on this one's commit
    const link = new URL(process.env.TREEFY_E2E_URL!);
    await fetch(
      `${link.origin}/api/review?project=tea-timer&entry=${big}&again=1`,
      { headers: { authorization: `Bearer ${link.searchParams.get("key")}` } }
    );
  }
}

test.describe("a page scrolls to its foot and stays there", () => {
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
      // What's left to scroll: less than the bars over it take, about as much, more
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

test("Alt and Z at a pane's foot folds the bars, and they stay folded, on the next page too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const away = () =>
    page.evaluate(() => document.documentElement.classList.contains("zen"));
  await go(page, `#wizard?entry=${commit("TWO")}&step=0`);
  await page.locator(".wmain").evaluate((el) => (el.scrollTop = 9999));
  await page.waitForTimeout(900);
  await page.keyboard.press("Alt+KeyZ");
  await page.waitForTimeout(1200);
  expect(await away()).toBe(true);
  await page.keyboard.press("Digit4");
  await page.waitForTimeout(700);
  expect(await away()).toBe(true);
});

test.describe("a press never moves what it's on from under the pointer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const [name, hash, act] of [
    ["the Wizard", `#wizard?entry=${steep}&step=0`, undefined],
    ["its closing step", `#wizard?entry=${steep}&step=9`, undefined],
    ["Overview", "#overview", undefined],
    ["Review", `#review?entry=${steep}`, undefined],
    ["Diff", `#diff?entry=${steep}`, undefined],
    ["PRs", "#prs?pr=branch%3Awt%2Fsteep-alarm", undefined],
    ["Files", "#files?file=src%2Fbrew.ts", undefined],
    ["Files' search", "#files?find=tea", undefined],
    ["Docs", "#docs?doc=docs%2Fbrew.md", undefined],
    ["the review session", "#overview", "KeyT"],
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
      const root = act === "KeyT" ? ".dock" : act ? ".modal" : "body";
      const all = await page
        // The session's name, let go of elsewhere, drags its window (round-four.visual.test.ts)
        .locator(`${root} :is(button, summary, [role=button]):not(.dockt)`)
        .all();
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
      expect(seen).toBeGreaterThan(3);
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

  test("the top bar: treefy, the project, the change, the search, the time on it, Refresh, Settings, Help", async ({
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
      "0m on this change: the timesheet",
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

  test("Settings: what's left to set, and what an older version kept: the Lab's are there again, the rest changes nothing (ADR-171)", async ({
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
    ).toEqual(["centered show-keys", "0.8", "2", "32px"]);
    await page.keyboard.press("KeyP");
    const left: Record<string, string[]> = {};
    for (const tab of await page.locator(".snav [role=tab]").all()) {
      await tab.click();
      left[(await tab.textContent())!] = await page
        .locator(".sbody2 .srow .sl")
        .allTextContents();
    }
    expect(left).toEqual({
      Look: ["Theme", "Colors", "Size", "Picture"],
      "Motion and sound": ["Reduce motion", "Chime when you check"],
      Window: ["Start in zen", "Session tab"],
      Code: [
        "Lines around a change",
        "Minimap",
        "Text size",
        "Tab width",
        "Wrap long lines",
      ],
      GitHub: ["Send my verdict to GitHub", "Mark files Viewed on GitHub"],
      Lab: [
        "Go on after a check",
        "Double Space",
        "Fold reviewed changes",
        "Split a file by its changes",
        "A change's check",
        "Chime when you uncheck",
        "Line height",
        "Tree indent",
        "Center the content",
        "Leave out shared indentation",
        "Minimap size",
        "Show shortcuts",
      ],
      "Your data": ["Record how I use treefy", "Start over"],
      "Linked repos": [],
      "Review marks": ["Start over"],
    });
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
    test(`${motion === "reduce" ? "with less motion, at once" : "bright as it comes on, then a trace"}; a press puts it out`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await go(page, `#wizard?entry=${steep}&step=0`);
      expect((await lights(page)).map((x) => x || 0)).not.toContain(0.22);
      await page.keyboard.press("KeyD");
      if (motion === "no-preference") {
        await expect
          .poll(async () => (await lights(page))[1], { intervals: [30] })
          .toBeGreaterThan(0.9);
      }
      await page.waitForTimeout(motion === "reduce" ? 60 : 1300);
      expect(await lights(page)).toEqual([0, 0.22]);
      await page.keyboard.press("KeyA");
      await page.waitForTimeout(motion === "reduce" ? 60 : 1400);
      expect(await lights(page)).toEqual([0.22, 0]);
      // It takes no press, and a press puts it out
      await page.locator(".wmain .chg .ch").first().click();
      await expect(page.locator("html")).not.toHaveClass(/keyed/);
    });
  }
});

test("the light follows Review's panes: D lights the code, A the tree", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, `#review?entry=${steep}&doc=docs%2Fbrew.md&node=0.2`);
  const lit = () =>
    page.locator(".onepanes").evaluate((el) =>
      (["::before", "::after"] as const).map((x) => {
        const css = getComputedStyle(el, x);
        return [Math.round(Number(css.width.replace("px", ""))), css.opacity];
      })
    );
  const wide = (css: string) =>
    page.locator(css).evaluate((el) => Math.round(el.clientWidth));
  await page.keyboard.press("KeyD");
  await page.waitForTimeout(1400);
  const [tree, code] = await lit();
  expect([tree![1], code![1]]).toEqual(["0", "0.22"]);
  expect(
    Math.abs(code![0]! - (await wide(".onepanes > .chgpane")))
  ).toBeLessThan(16);
  await page.keyboard.press("KeyA");
  await page.waitForTimeout(1400);
  expect((await lit()).map(([, on]) => on)).toEqual(["0.22", "0"]);
  expect(
    Math.abs(tree![0]! - (await wide(".onepanes > .flowpane")))
  ).toBeLessThan(16);
});

test("what a reference opened stays by it as the page scrolls and the bars fold away under it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  const many = encodeURIComponent(`commit:${process.env.TREEFY_E2E_MANY}`);
  await go(page, `#diff?entry=${many}`);
  const word = page.locator(".chg .src span", { hasText: /^cup1x59$/ });
  const at = (await word.boundingBox())!;
  await page.mouse.move(at.x + 8, at.y + at.height / 2);
  await page.keyboard.press("F12");
  const card = page.locator(".pk");
  await expect(card).toBeVisible();
  await page.waitForTimeout(400);
  const apart = async () => {
    const [a, b] = [(await word.boundingBox())!, (await card.boundingBox())!];
    return Math.round(b.y - a.y);
  };
  const was = await apart();
  const top = (await card.boundingBox())!.y;
  // The page under it, scrolled, and slid by the bars
  await page.mouse.move(800, 640);
  await page.mouse.wheel(0, 60);
  await page.waitForTimeout(300);
  await page.keyboard.press("Alt+KeyZ");
  await page.waitForTimeout(700);
  expect((await card.boundingBox())!.y).toBeLessThan(top - 120);
  expect(Math.abs((await apart()) - was)).toBeLessThanOrEqual(1);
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
          getComputedStyle(el, "::before").backgroundColor,
        ]);
    await page.locator(".chg .cl").first().waitFor();
    expect((await glass())[0]).toBe("none");
    await wheel(page, ".chgpane", 6, 100);
    await expect.poll(async () => (await glass())[0]).toMatch(/^blur/);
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
    await page.keyboard.press("Digit6");
    const row = page.locator(".xtree .xr").last();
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

  test("your agent's call on a step's node is by its title, not on the row under it too", async ({
    page,
  }) => {
    const store = join(
      process.env.TREEFY_E2E_TEAPOT!,
      "../tea-timer/.git/treefy"
    );
    savePrereview(store, {
      entry: "branch:wt/big",
      steps: [
        {
          at: { doc: "docs/brew.md", node: "steep" },
          call: "?",
          text: "Is the record kept twice?",
          title: "The record",
        },
      ],
      title: "Pre-review",
      written: "2026-12-01T10:00:00Z",
    });
    try {
      await open(page, `#wizard?entry=${big}&step=0`);
      await expect(page.locator(".wcard > h2 .cpw")).toHaveCount(1);
      await expect(page.locator(".wctx .cpw")).toHaveCount(0);
    } finally {
      rmSync(
        join(store, "prereviews", `${encodeURIComponent("branch:wt/big")}.json`)
      );
    }
  });

  test("a node's words are read once, under its flow, which says its name alone there; no count of what its cards count, no path in a title", async ({
    page,
  }) => {
    await open(page, `#wizard?entry=${commit("MUST")}&step=0`);
    const step = page.locator(".wcard");
    const times = async (words: string) =>
      (await step.textContent()).split(words).length - 1;
    await expect(step.locator("h2")).toHaveText("steep");
    expect(await times("a timer for the tea's time")).toBe(1);
    expect(await times("in 2 changes")).toBe(0);
    // Its flow is named by its own first node, not over it as well
    expect(await times("Brewing a cup")).toBe(1);
    // The others of its flow keep theirs
    await expect(page.locator(".wctx .grp").first()).toContainText(
      "the tea picked"
    );
    // A flow's step says each of its nodes the same way
    await open(page, `#wizard?entry=${big}&step=0`);
    await expect(step.locator(".wpart").first()).toBeVisible();
    expect(await times("a timer for the tea's time")).toBe(1);
    // Its title, its first node, and that node's own words and code
    expect(await times("Brewing a cup")).toBe(3);
  });

  test("the whole tree lies over a step, its node picked, by a press on its way or a key: walked as in Review, D goes to a node's step, a press opens it in Review; closed, all is where it was", async ({
    page,
  }) => {
    await open(page, "#wizard?entry=branch%3Awt%2Fsteep-alarm&step=2");
    const at = page.url();
    const main = page.locator(".wmain");
    await main.evaluate((x) => x.scrollTo(0, 120));
    const was = await main.evaluate((x) => [
      x.scrollTop,
      x.getBoundingClientRect().left,
    ]);
    const drawer = page.locator(".wholetree");
    const sel = drawer.locator(".onerow.sel");
    const title = await page.locator(".wcard > h2").textContent();
    await page.locator(".wctx .grp").first().click();
    await expect(drawer).toBeVisible();
    await expect(sel).toBeInViewport();
    const picked = await sel.locator(".onename").textContent();
    // The keys are the tree's: a step stays, a node goes
    await page.keyboard.press("w");
    await expect(sel.locator(".onename")).not.toHaveText(picked!);
    expect(page.url()).toBe(at);
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    expect(page.url()).toBe(at);
    expect(
      await main.evaluate((x) => [x.scrollTop, x.getBoundingClientRect().left])
    ).toEqual(was);
    // By its key, which closes it too
    await page.keyboard.press("x");
    await expect(sel.locator(".onename")).toHaveText(picked!);
    await page.keyboard.press("x");
    await expect(drawer).toHaveCount(0);
    // D on a node goes to the step that reads it
    await page.keyboard.press("x");
    await page.keyboard.press("s");
    const to = await sel.locator(".onename").textContent();
    await page.keyboard.press("d");
    await expect(drawer).toHaveCount(0);
    await expect(page.locator(".wcard")).toContainText(to!);
    expect(await page.locator(".wcard > h2").textContent()).not.toBe(title);
    // And no farther: the same press is none of the step's
    await expect(page.locator(".wizard")).toHaveAttribute("data-keys", "node");
    // One pressed opens in Review, read by a step or not, and Back is the step
    const step = page.url();
    await page.keyboard.press("x");
    await drawer.getByText("2 untouched").click();
    await drawer.getByText("heat the water").click();
    await expect(page).toHaveURL(/#review\?.*doc=docs%2Fbrew.md&node=0.1/);
    await expect(drawer).toHaveCount(0);
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(page).toHaveURL(step);
  });

  test("no key of its is mute: Esc leaves the changes as A does, more of the file opens with no card picked, and Space at its end names the verdict's", async ({
    page,
  }) => {
    await go(page, `#wizard?entry=${steep}&step=0`);
    const wizard = page.locator(".wizard");
    await page.keyboard.press("KeyD");
    await expect(wizard).toHaveAttribute("data-keys", "change");
    await page.keyboard.press("Escape");
    await expect(wizard).toHaveAttribute("data-keys", "node");
    // The key its row's tooltip names, on the card in view
    await go(page, `#wizard?entry=${commit("MUST")}&step=0`);
    const more = page.locator(".wmain .chg").first().locator(".cmore.up");
    await expect(more).toHaveCount(1);
    await page.keyboard.press("Alt+Shift+KeyW");
    await expect(more).toHaveCount(0);
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press("Space");
      await page.waitForTimeout(80);
    }
    await expect(page.locator(".whead .progress .num")).toHaveText("2/2");
    await expect(
      page.locator(".toast", { hasText: "approves it" })
    ).toHaveCount(0);
    await page.keyboard.press("Space");
    await expect(page.locator(".toast").last()).toContainText(/approves it/);
  });

  test("a key right behind another acts on the step that one went to", async ({
    page,
  }) => {
    await open(page, `#wizard?entry=${steep}&step=0`);
    await expect(page.locator(".wi")).toHaveCount(5);
    // Both in one frame, as fast hands press them: on to the second step, then into its changes
    const cdp = await page.context().newCDPSession(page);
    const down = (code: string, key: string) =>
      cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code, key });
    await Promise.all([
      down("KeyS", "s"),
      down("KeyS", "s"),
      down("KeyD", "d"),
    ]);
    await expect(page).toHaveURL(/step=2/);
    await expect(page.locator(".wizard")).toHaveAttribute(
      "data-keys",
      "change"
    );
  });
});

test.describe("the box keeps you on the page you read a change on", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const pick = async (page: Page, words: string) => {
    await page.keyboard.press("Control+KeyK");
    await page.keyboard.type(words);
    await page.locator(".palette .pi.on").waitFor();
    await page.keyboard.press("Enter");
  };

  for (const [view, pane] of [
    ["review", ".chgpane"],
    ["wizard", ".wmain"],
    ["diff", ".chgpane"],
  ] as const) {
    test(`${view}: a changed file is its card there; another file, a flow and a line of it open over the page, and Esc gives it back`, async ({
      page,
    }) => {
      await go(page, `#${view}?entry=${steep}`);
      const here = new RegExp(`#${view}\\?`);
      await pick(page, "src/notify.ts");
      const card = page.locator(`${pane} .chg[data-hunk^="src/notify.ts"]`);
      await expect(card.first()).toBeInViewport();
      await expect(page).toHaveURL(here);
      const at = page.url();
      const peek = page.locator(".pk");
      for (const [words, says] of [
        ["src/kettle.ts", "heat"],
        ["Telling you it's ready", "chime"],
      ] as const) {
        await pick(page, words);
        await expect(peek).toContainText(says);
        expect(page.url()).toBe(at);
        await page.keyboard.press("Escape");
        await expect(peek).toHaveCount(0);
      }
      // A flow the change touches is its row in Review
      if (view === "review") {
        await pick(page, "Brewing a cup");
        await expect(page.locator(".onerow.sel")).toContainText(/brewing/i);
        await expect(page).toHaveURL(here);
      }
      // Another change, read the same way
      await pick(page, "a big record");
      await expect(page).toHaveURL(new RegExp(`#${view}\\?entry=${big}`));
    });
  }
});

test.describe("a change read by Space alone, to its verdict", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const read = (page: Page) => page.locator(".progress .num").first();

  test("Review: a node's last card marks its reworded words too and goes on, and at the end is the verdict, its keys named", async ({
    page,
  }) => {
    await open(page, `#review?entry=${steep}&doc=docs%2Fbrew.md&node=0.2`);
    await expect(page.locator(".onerow.sel")).toContainText("steep");
    await page.keyboard.press("KeyD");
    await page.keyboard.press("Space");
    await page.keyboard.press("Space");
    // Nothing of it left open, for all that its words changed as well; what's next is picked
    await expect(
      page.locator(".onerow", { hasText: "steep" }).locator(".ck")
    ).toHaveClass(/done/);
    await expect(page.locator(".onerow.sel")).not.toContainText("steep");
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Space");
      await page.waitForTimeout(80);
    }
    // What's over the node it began at is said, a press away
    await page.getByRole("button", { name: /left above/ }).click();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Space");
      await page.waitForTimeout(80);
    }
    await expect(read(page)).toHaveText("5/5");
    await expect(page.locator(".toast").last()).toContainText(/approves it/);
    await expect(
      page.getByRole("button", { name: "Approve", exact: true })
    ).toBeInViewport();
    await page.keyboard.press("KeyR");
    await expect(page.locator(".vbtn.ok")).toHaveClass(/on/);
    await expect(page.locator(".chead .csaid")).toHaveText("Approved");
  });

  test("the Wizard: from its first step to its verdict, on its own foot; an open must-fix is named as it's approved", async ({
    page,
  }) => {
    // The step it starts from is read in the others too
    await open(page, `#wizard?entry=${steep}&step=0`);
    await page.keyboard.press("KeyS");
    await page.keyboard.press("KeyD");
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press("Space");
      await page.waitForTimeout(80);
    }
    await expect(read(page)).toHaveText("5/5");
    const foot = page.locator(".wnav");
    await expect(foot.getByRole("button", { name: "Approve" })).toHaveText(
      /Approve/
    );
    await foot.getByRole("button", { name: "Request changes" }).click();
    await page.keyboard.type("Test the short steep");
    await page.keyboard.press("Enter");
    await expect(foot.locator(".vbtn.ask")).toHaveClass(/on/);
    await page.waitForTimeout(400);
    await page.keyboard.press("KeyR");
    await expect(page.locator(".toast").last()).toContainText(
      /but 1 must-fix is still open/
    );
    await expect(page).toHaveURL(/#wizard/);
  });

  test("Review by the mouse alone, on a laptop and a phone: a check beside each title, nothing moved by it, and at the page's end the verdict", async ({
    page,
  }) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 700 });
      await go(page, `#review?entry=${steep}`);
      if (width === 390) {
        await page.locator(".onerow").nth(1).click();
        await page.waitForTimeout(500);
      }
      // From its top: it opens where it was left, and what's over that isn't drawn
      await page.locator(".chgpane").evaluate((pane) => pane.scrollTo(0, 0));
      await page.waitForTimeout(400);
      const checks = page.locator(".onetitle .ck");
      for (let i = 0; i < 3; i++) {
        const check = page.locator(".onetitle .ck.todo").first();
        await check.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        const at = await check.elementHandle();
        const y = (await at!.boundingBox())!.y;
        await check.click();
        await page.waitForTimeout(600);
        expect(Math.abs((await at!.boundingBox())!.y - y)).toBeLessThan(2);
      }
      await expect(page.locator(".onetitle .ck.todo")).toHaveCount(0);
      await expect(checks).toHaveCount(3);
      await expect(read(page)).toHaveText("5/5");
      const approve = page.getByRole("button", { name: "Approve" });
      await expect(approve).toHaveCount(1);
      await approve.scrollIntoViewIfNeeded();
      await approve.click();
      await expect(approve).toHaveText(/Approved/);
      // As it came, for the next
      await approve.click();
      for (const back of [0, 1, 2]) {
        await page.keyboard.press("Control+KeyZ");
        await page.waitForTimeout(back ? 80 : 200);
      }
      await expect(read(page)).toHaveText("0/5");
    }
  });

  test("with files not read, the button says how many and waits for a second press; so does R", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await go(page, `#review?entry=${steep}`);
    const approve = page.getByRole("button", { name: "Approve" });
    await approve.scrollIntoViewIfNeeded();
    await approve.click();
    await expect(approve).toHaveText(" 5 of 5 files not read: approve anyway?");
    await expect(page.locator(".csaid")).toHaveCount(0);
    await page.waitForTimeout(300);
    await approve.click();
    await expect(approve).toHaveText(" Approved");
    await approve.click();
    await expect(approve).toHaveText(" Approve");
    await page.keyboard.press("KeyR");
    await expect(page.locator(".toast").last()).toContainText(
      "5 of 5 files not read"
    );
    await expect(page.locator(".csaid")).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.keyboard.press("KeyR");
    await expect(page.locator(".csaid")).toHaveText("Approved");
    await page.keyboard.press("KeyR");
    await expect(page.locator(".csaid")).toHaveCount(0);
  });

  for (const view of ["review", "wizard", "diff"]) {
    test(`${view}: Space held down marks what's picked once, never the rest you haven't read`, async ({
      page,
    }) => {
      await open(page, `#${view}?entry=${steep}`);
      // A key held comes again and again, as Playwright's does while it's down
      for (let i = 0; i < 20; i++) {
        await page.keyboard.down("Space");
        await page.waitForTimeout(i ? 30 : 400);
      }
      await page.keyboard.up("Space");
      await expect(read(page)).toHaveText(/^1\/[45]$/);
      // Let go, it's a press again
      await page.keyboard.press("Space");
      await expect(read(page)).not.toHaveText(/^1\//);
    });
  }

  test("a note on code no node explains opens by it, not in the middle of nowhere, and says where it was", async ({
    page,
  }) => {
    await open(
      page,
      `#review?entry=${steep}&doc=${encodeURIComponent("\u2205")}&node=Code%20no%20node%20explains`
    );
    await page.keyboard.press("KeyF");
    const head = (await page.locator(picked).boundingBox())!;
    const at = (await page.locator("textarea:focus").boundingBox())!;
    expect(at.y - (head.y + head.height)).toBeLessThan(140);
    await page.keyboard.type("Where is it used?");
    await page.keyboard.press("Enter");
    await expect(page.locator("textarea:focus")).toHaveCount(0);
    await page.keyboard.press("F4");
    await expect(page.locator(".dockl")).toContainText(
      "Review › Code no node explains"
    );
  });
});

test("some of a branch's commits read whole say so, not that all of it is", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, `#review?entry=${big}`);
  await page.keyboard.press("KeyC");
  await page.locator(".cpick", { hasText: "a reminder a minute" }).click();
  await expect(page.locator(".cbtn")).toContainText("Commit 1 of 2");
  const end = page.locator(".oneend");
  // What it approves is all of the branch, and it says which
  await expect(end.locator(".vbtn.ok")).toHaveText(" Approve wt/big");
  await expect(end).not.toContainText("reviewed");
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Space");
    await page.waitForTimeout(80);
  }
  await expect(end).toContainText("These commits are reviewed");
});

test("the find goes to a node's words and to its code on the page, and back from another page it's where you left it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, `#review?entry=${steep}&doc=docs%2Fbrew.md&node=0`);
  for (const [words, name] of [
    ["turns bitter", /steep/],
    ["the water heated", /brewing a cup/i],
    ["ready in a minute", /steep/],
  ] as const) {
    await page.keyboard.press("Control+KeyF");
    await page.keyboard.type(words);
    await page.keyboard.press("Enter");
    await expect(page.locator(picked).first()).toHaveText(name);
    await page.keyboard.press("Escape");
    await expect(page.locator(".fd")).toHaveCount(0);
    await page.waitForTimeout(300);
  }
  await wheel(page, ".chgpane", 2, 60);
  const at = () =>
    page.evaluate(() => [
      document.querySelector(".onerow.sel .onename")!.textContent,
      Math.round(document.querySelector(".chgpane")!.scrollTop),
    ]);
  const was = await at();
  await page.keyboard.press("Digit3");
  await expect(page.locator(".wizard")).toBeVisible();
  await page.keyboard.press("Digit2");
  await expect(page.locator(picked).first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(await at()).toEqual(was);
});

test.describe("your agent commits while you read", () => {
  test.use({ viewport: { width: 1440, height: 700 } });

  /** A node put before the others, so each one's place moves on by one. */
  const pot = (text: string) =>
    text.replace("├── 1.", "├── a warm pot first → by the kettle\n├── 1.");

  test("Review: the node and the card you're on stay the ones you're on, where you scrolled them, with one of each put before them", async ({
    page,
  }) => {
    await go(
      page,
      `#review?entry=${big}&doc=docs%2Fbrew.md&node=0.2&file=src%2Fnotify.ts&hunk=0`
    );
    const row = page.locator(".onerow.sel");
    const card = page.locator(".chg.sel");
    const read = page.locator(".chgpane");
    await expect(row).toContainText("steep");
    await expect(card).toContainText("export function remind");
    // Where it is on screen, not how far the pane is scrolled: a card above it may grow as its file comes
    const top = () => card.evaluate((el) => el.getBoundingClientRect().top);
    await page.waitForTimeout(700);
    const was = await top();
    expect(await read.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await committed(
      {
        "docs/brew.md": pot,
        // Far enough above to be a change of its own
        "src/notify.ts": (text) => `// How a cup calls you\n${text}`,
      },
      async () => {
        await expect(
          page.locator(".onerow", { hasText: "a warm pot first" })
        ).toBeVisible({ timeout: 15_000 });
        await expect(row).toContainText("steep");
        await expect(card).toContainText("export function remind");
        await expect(page).toHaveURL(/node=0\.3&file=src%2Fnotify\.ts&hunk=1/);
        expect(await top()).toBe(was);
      }
    );
  });

  for (const [view, hash, file, press] of [
    ["Review", "review?node=0", "src/brew.ts", ".onerow.sel .ck"],
    ["Review, by its key", "review?node=0", "src/brew.ts", undefined],
    ["Wizard", "wizard?step=0", "src/meta/snapshot.json", ".wnav .primary"],
    [
      "Wizard, by its key",
      "wizard?step=0",
      "src/meta/snapshot.json",
      undefined,
    ],
    ["Diff", "diff?hunk=0", "src/brew.ts", ".chg.sel .chz"],
    ["Diff, by its key", "diff?hunk=0", "src/brew.ts", undefined],
  ] as const) {
    test(`${view}: what lands as you press is not marked by that press, which says so and leaves you there; the next marks it`, async ({
      page,
    }) => {
      // The Wizard, sent to a doc, would open at the step that reads it, not at the one named
      const open = hash.startsWith("diff")
        ? `&file=${encodeURIComponent(file)}`
        : hash.startsWith("wizard")
          ? ""
          : "&doc=docs%2Fbrew.md";
      await go(page, `#${hash}&entry=${big}${open}`);
      const line = page.locator(".cl.add", { hasText: "never called" }).first();
      const done = () =>
        page.evaluate(() => document.querySelectorAll(".chg.done").length);
      const at = press && (await page.locator(press).first().boundingBox());
      if (at) {
        await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
        await page.mouse.down();
      }
      await committed(
        {
          [file]: (text) => text.replace("\n", "\n// never called\n"),
        },
        async () => {
          await page.waitForFunction(
            () =>
              [...document.querySelectorAll(".cl.add")].some((x) =>
                x.textContent?.includes("never called")
              ),
            undefined,
            { polling: "raf", timeout: 15_000 }
          );
          await (at ? page.mouse.up() : page.keyboard.press("Space"));
          await expect(page.locator(".toasts")).toContainText(
            "This just changed: read it, then mark it"
          );
          expect(await done()).toBe(0);
          await expect(line).toBeVisible();
          await page.waitForTimeout(700);
          await page.keyboard.press("Space");
          await expect
            .poll(async () => (await done()) > 0 || !(await line.isVisible()))
            .toBe(true);
          await page.keyboard.press("Control+KeyZ");
        }
      );
    });
  }

  test("Review: with no card picked, the node stays", async ({ page }) => {
    await go(page, `#review?entry=${big}&doc=docs%2Fbrew.md&node=0.2`);
    await committed({ "docs/brew.md": pot }, async () => {
      await expect(
        page.locator(".onerow", { hasText: "a warm pot first" })
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.locator(".onerow.sel")).toContainText("steep");
      await expect(page.locator(picked)).toContainText("steep");
    });
  });

  test("Review: code a node names anew is said under its words, but where its card is right below", async ({
    page,
  }) => {
    await go(page, `#review?entry=${big}&doc=docs%2Fbrew.md&node=0.2`);
    const names = page.locator(".oneread .saysof");
    await expect(page.locator(".oneread")).toContainText("its record kept");
    await expect(names).toHaveCount(0);
    await committed(
      {
        "docs/brew.md": (text) =>
          text.replace(
            "src/timer.ts#steep\n",
            "src/timer.ts#steep, src/teas.ts#teaOf\n"
          ),
      },
      async () => {
        await expect(names).toHaveText("src/teas.ts#teaOf", {
          timeout: 15_000,
        });
        await expect(names.locator("ins")).toHaveText("src/teas.ts#teaOf");
      }
    );
  });

  test("the Wizard: the step you read stays the one you read, with one put before it", async ({
    page,
  }) => {
    await go(page, `#wizard?entry=${big}&step=1`);
    const step = page.locator(".wi.on .wt");
    await expect(step).toHaveText("Code no node explains");
    // Its foot in view, on a screen too low for all of it
    await page.setViewportSize({ width: 1440, height: 320 });
    const main = page.locator(".wmain");
    const top = () => main.evaluate((el) => el.scrollTop);
    await main.evaluate((el) => (el.scrollTop = 20));
    expect(await top()).toBe(20);
    // A flow the change left alone so far: its step comes before
    await committed(
      {
        "docs/notify.md": (text) =>
          text.replace(
            /^(├──|└──) /m,
            "├── a word first → so you hear it\n$1 "
          ),
      },
      async () => {
        await expect(page.locator(".wi")).toHaveCount(3, { timeout: 15_000 });
        await expect(step).toHaveText("Code no node explains");
        await expect(page).toHaveURL(/step=2/);
        expect(await top()).toBe(20);
      }
    );
  });
});

test("the Wizard: a change read under one node says it's must-read by another, whose step holds it no more; under its own the tree says it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, `#wizard?entry=${commit("MUST")}&step=0`);
  const sign = page.getByLabel("Must read", { exact: true });
  await expect(page.locator(".wmain .wctx")).toContainText("steep");
  await expect(page.locator(".wmain .chg", { has: sign })).toHaveCount(0);
  await committed(
    {
      "docs/brew.md": (text) =>
        text
          .replace("```tree\n", "```tree\nLegend: ① must read\n")
          .replace(
            "└── 3. steep",
            "├── ① the record → src/meta/snapshot.json\n└── 3. steep"
          ),
    },
    async () => {
      await go(page, `#wizard?entry=${big}`);
      await page.locator(".wi", { hasText: "steep" }).click();
      await expect(page.locator(".wmain .chg", { has: sign })).toContainText(
        "snapshot.json"
      );
    }
  );
});

test("the Wizard's step is there again by its place, though its agent put a step before it while you were on another page (ADR-171)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, `#wizard?entry=${big}`);
  const card = page.locator(".wcard");
  await page.locator(".wi").first().click();
  await page.waitForTimeout(300);
  const was = await card.getAttribute("data-at");
  await page.keyboard.press("2");
  await page.waitForTimeout(500);
  await committed(
    {
      "docs/brew.md": (text) =>
        text
          .replace("```tree\n", "```tree\nLegend: ① must read\n")
          .replace("└── 3. steep", "├── ① a warm pot first\n└── 3. steep"),
    },
    async () => {
      await expect(
        page.locator(".onerow", { hasText: "a warm pot first" })
      ).toBeVisible({ timeout: 15_000 });
      await page.keyboard.press("3");
      await expect(card).toHaveAttribute("data-at", was!);
      await expect(page.locator(".wi").first()).toContainText(
        "a warm pot first"
      );
    }
  );
});

for (const [name, key] of [
  ["the Wizard", "3"],
  ["Diff", "4"],
  ["Review", "2"],
] as const) {
  test(`${name} opened again by its key once the agent committed shows what's new since your check, not all of it for the place you had (ADR-171)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await go(page, `#diff?entry=${big}`);
    const cards = page.locator(".chgpane .chg[data-hunk]");
    await cards.first().waitFor();
    for (let i = 0; i < 12; i++) {
      if (!(await page.locator(".chgpane .chg:not(.done)").count())) {
        break;
      }
      await page.keyboard.press("Space");
      await page.waitForTimeout(350);
    }
    // Left at a place there too, or, for Review, only on Diff
    if (key !== "2") {
      await page.keyboard.press(key);
      await page.waitForTimeout(700);
    }
    await page.keyboard.press("1");
    await page.waitForTimeout(400);
    await committed(
      {
        "src/notify.ts": (text) => `// How a cup calls you\n${text}`,
      },
      async () => {
        await page.waitForTimeout(3000);
        await page.reload();
        await page.waitForTimeout(1200);
        await page.keyboard.press(key);
        await page.waitForTimeout(1200);
        await expect(
          page.getByRole("button", { name: "Since your last check" })
        ).toHaveAttribute("aria-pressed", "true");
        // The Wizard has it under its node's step, the others as its card
        await (key === "3"
          ? expect(page.locator(".wlist .wi")).toHaveCount(2)
          : expect(
              page
                .locator("main .chg:not(.done)", { hasText: "notify.ts" })
                .first()
            ).toBeVisible());
      }
    );
  });
}

test("the Wizard: a must-read step whose code another reads shows that code itself, checked here or there (ADR-171)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await committed(
    {
      "docs/brew.md": (text) =>
        text
          .replace("```tree\n", "```tree\nLegend: ① must read\n")
          .replace(
            "└── 3. steep",
            "├── ① the record → src/meta/snapshot.json\n├── ① its reader → src/meta/snapshot.json\n└── 3. steep"
          ),
    },
    async () => {
      await go(page, `#wizard?entry=${big}`);
      for (const name of ["the record", "its reader"]) {
        await page.locator(".wi", { hasText: name }).click();
        await expect(page.locator(".wmain .chg[data-hunk]")).toContainText(
          "snapshot.json"
        );
        await expect(page.locator(".wmain .onehint")).toHaveCount(0);
      }
      // By the keys too, and its check is the other's
      await page.keyboard.press("KeyD");
      await page.keyboard.press("KeyS");
      await page.keyboard.press("Space");
      await page.locator(".wi", { hasText: "the record" }).click();
      await expect(
        page.locator(".wmain .chg[data-hunk] .ck").first()
      ).toHaveClass(/done/);
    }
  );
});

test.describe("words that read as they're meant", () => {
  test("what the change did to a node is said beside its name, not struck through with it", async ({
    page,
  }) => {
    // Laid out by itself in a line, it takes no line struck through the words around it
    const struck = (el: Element) => {
      let out = "";
      for (let at: Element | null = el; at; at = at.parentElement) {
        const css = getComputedStyle(at);
        out += css.textDecorationLine;
        if (css.display.startsWith("inline-")) {
          break;
        }
      }
      return out.includes("line-through");
    };
    await committed(
      {
        "docs/brew.md": (text) =>
          text
            .split("\n")
            .filter((l) => !l.includes("2. heat the water"))
            .join("\n"),
      },
      async () => {
        await go(page, `#review?entry=${big}&doc=docs%2Fbrew.md`);
        await page.locator(".onerow", { hasText: "heat the water" }).click();
        const head = page.locator(picked);
        await expect(head).toHaveText("2. heat the waterremoved");
        expect(await head.locator(".onesaid").evaluate(struck)).toBe(false);
        expect(await head.locator("span").first().evaluate(struck)).toBe(true);
      }
    );
  });

  test("what an undo took back is said in the page's words: a node, or how many changes", async ({
    page,
  }) => {
    const said = page.locator(".toast").last();
    for (const [keys, words] of [
      [["Space"], "Undone: Marked a node reviewed"],
      [["KeyD", "Space"], "Undone: Marked 1 change reviewed"],
      [
        ["Space", "KeyW", "Control+Space"],
        "Undone: Marked a node not reviewed",
      ],
    ] as const) {
      await go(page, `#review?entry=${steep}&doc=docs%2Fbrew.md&node=0.2`);
      await expect(page.locator(".onerow.sel .ck")).toHaveClass(/todo/);
      for (const key of keys) {
        await page.keyboard.press(key);
        await page.waitForTimeout(100);
      }
      await page.keyboard.press("Control+KeyZ");
      await expect(said).toHaveText(words);
      // Kept, both halves of it, before the page is opened again
      await page.waitForTimeout(400);
    }
  });

  test("a word longer than its line goes on under it, in a doc, a card over the page and a node's words, on a phone and a laptop", async ({
    page,
  }) => {
    const long = `Değiştirilemeyeceklerdenmişsinizcesine${"uzun".repeat(40)}`;
    const text = `# Demleme\n\n\`\`\`tree\nDemleme\n└── çayı bekletmek → süresi kadar\n\`\`\`\n\n## çayı bekletmek\n\n${long} ile başlar.\n`;
    await page.route(/\/api\/file\?/, (route) =>
      route.request().url().includes("brew.md")
        ? route.fulfill({ contentType: "text/plain", body: text })
        : route.continue()
    );
    await page.route(/\/api\/review\?/, async (route) => {
      const url = route
        .request()
        .url()
        .replaceAll(/&(after|have)=[^&]*/g, "");
      const res = await route.fetch({ url });
      const json = await res.json();
      // The page reads the change listed first too, which may hold no doc
      for (const s of json.docs[0]?.sections ?? []) {
        s.lines.push(` ${long}`);
      }
      return route.fulfill({ response: res, json });
    });
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const [hash, css] of [
        ["#docs?doc=docs%2Fbrew.md", ".docpanel .says"],
        [`#wizard?entry=${steep}&step=2`, ".wcard .says"],
        [
          `#review?entry=${steep}&doc=docs%2Fbrew.md&node=0.2`,
          ".oneread .says",
        ],
      ] as const) {
        await go(page, hash);
        if (width === 390 && hash.startsWith("#review")) {
          await page.locator(".onerow", { hasText: "steep" }).last().click();
        }
        const says = page
          .locator(css, { hasText: "Değiştirilemeyecek" })
          .last();
        await expect(says).toBeVisible();
        expect(
          await says.evaluate((el) => el.scrollWidth - el.clientWidth),
          `${hash} at ${width}`
        ).toBeLessThanOrEqual(1);
      }
    }
  });

  test("a note's place says its PR's mark before its words, not over them", async ({
    page,
  }) => {
    await go(page, "#overview");
    const css = await page.evaluate(() => {
      const chip = document.createElement("button");
      chip.className = "anchor linkish";
      chip.innerHTML =
        '<span class="prmk wait"><svg width="12" height="12"></svg></span><span>Review</span>';
      const box = document.createElement("div");
      box.className = "dplaces";
      box.append(chip);
      document.body.append(box);
      const [mark, words] = [...chip.children].map((x) =>
        x.getBoundingClientRect()
      );
      box.remove();
      return words!.left - mark!.right;
    });
    // Its dot stands 3 px past it
    expect(css).toBeGreaterThanOrEqual(4);
  });
});

test("a screen reader hears Review's tree as one: every row a node of it, how deep and whether it's folded, and nothing else in it", async ({
  page,
}) => {
  await go(page, `#review?entry=${steep}`);
  const tree = page.getByRole("tree");
  await expect(tree).toHaveCount(1);
  // A box that says it's none is passed over, as a reader does
  const rows = await tree.evaluate((el) => {
    const all = (x: Element): Element[] =>
      [...x.children].flatMap((c) =>
        c.getAttribute("role") === "presentation" ? all(c) : [c]
      );
    return all(el).map((x) => [
      x.getAttribute("role"),
      x.getAttribute("aria-level") !== null,
    ]);
  });
  expect(rows.length).toBeGreaterThan(4);
  for (const row of rows) {
    expect(row).toEqual(["treeitem", true]);
  }
  await expect(
    tree.getByRole("treeitem", { name: /untouched/, expanded: false })
  ).toHaveCount(1);
  // And one main part a page
  await go(page, `#wizard?entry=${steep}`);
  await expect(page.getByRole("main")).toHaveCount(1);
});

test("each stop of both tours points at a part the page has, and its words fit the card", async ({
  page,
}) => {
  test.setTimeout(120_000);

  await page.setViewportSize({ width: 1440, height: 900 });
  await go(page, "#overview");
  for (const tour of [0, 1]) {
    await page.keyboard.press("F1");
    await page.locator(".dtabs .tab", { hasText: "Tours" }).click();
    await page.locator(".tours-pick button").nth(tour).click();
    await page.locator(".tours button").first().click();
    const n = page.locator(".tour-card .tour-h .tour-n");
    await expect(n).toHaveText(/^1 of /);
    const all = Number((await n.textContent())!.split(" ").at(-1));
    for (let i = 1; i <= all; i++) {
      await expect(n).toHaveText(`${i} of ${all}`);
      const title = (await page.locator(".tour-card h3").textContent())!;
      await expect(page.locator(".tour-ring"), title).toBeVisible();
      const card = (await page.locator(".tour-card").boundingBox())!;
      expect(card.y, title).toBeGreaterThanOrEqual(0);
      if (i < all) {
        await page.keyboard.press("KeyD");
      }
    }
    await page.keyboard.press("Escape");
    await expect(page.locator(".tour-card")).toHaveCount(0);
  }
});

test("a first run: the tour is offered on Overview, over nothing there, and never lies over another page's buttons", async ({
  page,
}) => {
  const offer = page.locator(".tour-offer");
  /** What a press at the middle of each control in view would land on, where that isn't the control. */
  const covered = () =>
    page.evaluate(() => {
      const at = document.querySelector(".tour-offer");
      return at
        ? [...document.querySelectorAll("button, a, summary, input")].flatMap(
            (el) => {
              const r = el.getBoundingClientRect();
              const top = document.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2
              );
              return top && at.contains(top) && !at.contains(el)
                ? [el.textContent || el.getAttribute("aria-label")]
                : [];
            }
          )
        : [];
    });
  const first = (hash: string) =>
    open(page, hash, "dark", undefined, undefined, true, { toured: false });
  for (const view of ["wizard", "review", "diff", "files", "docs", "prs"]) {
    await first(`#${view}?entry=${commit("MUST")}`);
    await expect(offer).toHaveCount(0);
  }
  for (const width of [390, 768, 1440, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await first("#overview");
    await expect(offer).toBeVisible();
    // Down the page, whatever passes under it
    for (const y of [0, 200, 1e6]) {
      await page.evaluate((y) => scrollTo(0, y), y);
      expect(await covered()).toEqual([]);
    }
    await page.evaluate(() => scrollTo(0, 0));
    // Declined, its words take no room from the rows once they go
    const rows = () =>
      page
        .locator(".ix-sec")
        .first()
        .evaluate((el) => el.getBoundingClientRect().top);
    const before = await rows();
    await offer.locator("button", { hasText: "No" }).click();
    await expect(offer).toContainText("You can find it later");
    if (width > 390) {
      expect(await rows()).toBe(before);
    }
  }
});

test("Overview's health says what it looked at: the root tree's reach, and that no two changes write one doc", async ({
  page,
}) => {
  await page.route("**/api/project?*", async (r) => {
    const project = await (await r.fetch()).json();
    for (const f of project.catalog.flows) {
      f.variants = f.variants.slice(0, 1);
    }
    await r.fulfill({ json: project });
  });
  await open(page, "#overview");
  await expect(page.locator(".hrow")).toHaveText([
    "Root treedocs/index.md reaches 3 of 3 tree docs.",
    "Every doc is reachableEvery tree doc hangs under the root tree.",
    "No overlapping changesNo two branches or worktrees change the same tree doc.",
  ]);
});
