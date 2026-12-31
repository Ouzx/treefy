import { expect } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import { open } from "./open";
import { test } from "./test";

/**
 * How fast the app draws a long change: a card of 7,000 added lines opens with its first lines in sight, scrolls through without a
 * slow frame, and folds and unfolds at once. Budgets with room for a busy machine; a regression of the kind fixed in v0.16 to v0.18
 * (every line drawn, 55 ms frames, 300 ms presses) fails them.
 */
// With its scrollbars, as a window has them and Playwright hides
test.use({
  launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
  viewport: { width: 1440, height: 900 },
});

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

for (const lit of [false, true]) {
  test(`scrolling through it${lit ? ", a word in every record lit" : ""}, no frame slower than 50 ms at the 95th percentile`, async ({
    page,
  }) => {
    await open(page, LONG);
    if (lit) {
      // Each row a scroll draws is lit before the frame that shows it (round 19)
      const word = page.locator(".chg.sel .cl .src", { hasText: "schema" });
      const at = (await word.first().boundingBox())!;
      await page.mouse.click(at.x + 40, at.y + at.height / 2);
      await expect
        .poll(() =>
          page.evaluate(() => CSS.highlights.get("sel-all")?.size ?? 0)
        )
        .toBeGreaterThan(20);
    }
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
}

test("zen's slide moves the bars and the page on the compositor: the page restyled and laid out at its ends, not each frame", async ({
  page,
}) => {
  await open(page, LONG);
  await page.locator(".chgpane").evaluate((el) => el.scrollBy(0, 30_000));
  await page.waitForTimeout(500);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  // The main thread's time restyling and laying out the page, in milliseconds
  const spent = async () => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    const of = (name: string) => metrics.find((m) => m.name === name)!.value;
    return (of("RecalcStyleDuration") + of("LayoutDuration")) * 1000;
  };
  // Folded, then back, each slide a quarter of a second: v0.33.0 restyled and laid out the whole page each frame, some 200 ms a slide
  for (const folded of [true, false]) {
    const before = await spent();
    await page.keyboard.press("Alt+KeyZ");
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains("zen"))
      )
      .toBe(folded);
    await page.waitForTimeout(500);
    const took = (await spent()) - before;
    expect(took).toBeLessThan(30);
  }
});

test("a 20,000-line file of 60 changes in one card holds each side once: under 100 MB of heap once colored, no task over 200 ms (round 15)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { longest: number };
    w.longest = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        w.longest = Math.max(w.longest, e.duration);
      }
    }).observe({ type: "longtask", buffered: true });
  });
  await open(
    page,
    `#diff?entry=commit%3A${process.env.TREEFY_E2E_SHELVES}&file=src%2Fshelves.ts&hunk=0`,
    "dark",
    undefined,
    undefined,
    false
  );
  await page
    .locator(".chg.sel:not([data-reading]) .cl .src span[style]")
    .first()
    .waitFor();
  // Both sides colored to their ends meanwhile
  await page.waitForTimeout(5000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  // v0.34.0: every change and every stretch between held its own copies of the whole file, some 256 MB, and a 460 ms task
  expect(Math.round(usedSize / 1e6)).toBeLessThan(100);
  expect(
    await page.evaluate(
      () => (window as unknown as { longest: number }).longest
    )
  ).toBeLessThan(200);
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

/**
 * The longest task the page's own thread ran while `act` did its work, by the processor time it took, in milliseconds: a game or a
 * build beside the checks makes a frame late, and takes nothing from this.
 */
async function longestTask(
  browser: Browser,
  page: Page,
  act: () => Promise<unknown>
) {
  await browser.startTracing(page, {
    categories: ["__metadata", "disabled-by-default-devtools.timeline"],
  });
  await act();
  const { traceEvents } = JSON.parse(String(await browser.stopTracing())) as {
    traceEvents: {
      name: string;
      pid: number;
      tid: number;
      tdur?: number;
      args?: { name?: string };
    }[];
  };
  const mains = new Set(
    traceEvents.flatMap((e) =>
      e.name === "thread_name" && e.args?.name === "CrRendererMain"
        ? [`${e.pid}:${e.tid}`]
        : []
    )
  );
  const tasks = traceEvents.flatMap((e) =>
    e.name === "RunTask" && mains.has(`${e.pid}:${e.tid}`) && e.tdur
      ? [e.tdur / 1000]
      : []
  );
  expect(tasks.length).toBeGreaterThan(0);
  return Math.max(...tasks);
}

test("a Diff of 150 long cards folds zen away and back with no long task: only the cards near the view draw their minimaps (round 15)", async ({
  browser,
  page,
}) => {
  await open(page, `#diff?entry=commit%3A${process.env.TREEFY_E2E_MANY}`);
  await page.locator(".chgpane .chg .minimap.on").first().waitFor();
  await page.locator(".chgpane").evaluate((el) => el.scrollBy(0, 40_000));
  await page.waitForTimeout(500);
  // While the bars fold away, then while they come back: in v0.34.0 every card drew its strip again as zen resized the pane, a task
  // of some 400 ms here, at each turn of the scroll with auto zen
  // Of three turns the best counts: with every core taken, a task's own work takes longer too, and never less
  const best = new Map<boolean, number>();
  for (const folded of [true, false, true, false, true, false]) {
    const longest = await longestTask(browser, page, async () => {
      await page.keyboard.press("Alt+KeyZ");
      await page.waitForTimeout(700);
    });
    expect(
      await page.evaluate(() =>
        document.documentElement.classList.contains("zen")
      )
    ).toBe(folded);
    best.set(folded, Math.min(longest, best.get(folded) ?? longest));
  }
  expect(best.get(true), "folding").toBeLessThan(100);
  expect(best.get(false), "coming back").toBeLessThan(100);
});

test("over the picture behind the app, the change scrolls on the compositor, and a checked card keeps no body to ease (ADR-173)", async ({
  page,
}) => {
  await open(page, LONG, "dark", undefined, undefined, true, {
    picture: "north",
    lines: "whole",
  });
  const cdp = await page.context().newCDPSession(page);
  // The layers a scroll of their own is given
  const scrolls = new Promise<string[]>((done) =>
    cdp.on("LayerTree.layerTreeDidChange", async ({ layers }) => {
      const names: string[] = [];
      for (const l of layers ?? []) {
        const { compositingReasonIds } = await cdp.send(
          "LayerTree.compositingReasons",
          { layerId: l.layerId }
        );
        if (
          l.backendNodeId &&
          compositingReasonIds.includes("OverflowScrolling")
        ) {
          const { node } = await cdp.send("DOM.describeNode", {
            backendNodeId: l.backendNodeId,
          });
          names.push(node.attributes?.join(" ") ?? "");
        }
      }
      done(names);
    })
  );
  await cdp.send("DOM.enable");
  await cdp.send("LayerTree.enable");
  expect((await scrolls).join("\n")).toContain("chgpane");
  await cdp.detach();
  const card = page.locator(".chgpane .chg.sel");
  await page.keyboard.press("Space");
  await expect(page.locator(".chgpane .chg.done")).not.toHaveCount(0);
  await expect(page.locator(".chgpane .chg.done .cbody")).toHaveCount(0);
  await expect(card).toBeAttached();
});

test("a pane's scrollbar takes its room once: a layout of a long page is as quick with the bar in sight as with none (ADR-180)", async ({
  page,
}) => {
  await open(page, LONG);
  await page.locator(".chgpane .chg.sel [data-vi]").first().waitFor();
  const [bar, none] = await page.locator(".chgpane").evaluate((pane) => {
    /** The time of 40 layouts, each after a card's width is another by what's no pixel on screen. */
    const layouts = () => {
      const card = pane.querySelector<HTMLElement>(".chg.sel")!;
      const start = performance.now();
      for (let i = 0; i < 40; i++) {
        card.style.paddingBottom = `${i % 2}px`;
        void (pane as HTMLElement).scrollHeight;
      }
      card.style.paddingBottom = "";
      return performance.now() - start;
    };
    layouts();
    const shown = layouts();
    (pane as HTMLElement).style.scrollbarWidth = "none";
    layouts();
    return [shown, layouts()] as const;
  });
  expect(bar).toBeLessThan(none * 1.6 + 5);
});
