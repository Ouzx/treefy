import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open } from "./open";
import { test } from "./test";

// With scrollbars that take room, as Chrome's on Linux and Windows do, which a headless one leaves out
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const STEEP = "entry=branch%3Awt%2Fsteep-alarm";
const PAGES = [
  "#overview",
  `#review?${STEEP}`,
  `#wizard?${STEEP}`,
  `#diff?${STEEP}`,
  "#diff?entry=branch%3Awt%2Fbig",
  "#prs",
  "#files?entry=branch%3Awt%2Fbig&file=src%2Fbrew.ts",
  "#docs?doc=docs%2Fbrew.md",
];

/** Where the session's tab or its window ends at the right, and where what's there begins at its height: the page's edge, a scrollbar, a minimap under it. */
const against = (page: Page, css: string) =>
  page.evaluate((css) => {
    const el = document.querySelector<HTMLElement>(css)!;
    const z = Number(document.documentElement.style.zoom || 1);
    const box = el.getBoundingClientRect();
    const edge = document.documentElement.getBoundingClientRect().right;
    // The tab's cut end: what's past it isn't drawn
    const cut =
      css === ".edgetab"
        ? Number(
            getComputedStyle(el).clipPath.split(" ")[1]!.replace("px", "")
          ) * z
        : 0;
    const ends = box.right - cut;
    const meets = (r: DOMRect) => r.bottom > box.top && r.top < box.bottom;
    const bars = [...document.querySelectorAll<HTMLElement>("main, main *")]
      .filter(
        (x) =>
          x.checkVisibility() &&
          x.scrollHeight > x.clientHeight &&
          x.offsetWidth > x.clientWidth + 6 &&
          /auto|scroll/.test(getComputedStyle(x).overflowY) &&
          meets(x.getBoundingClientRect())
      )
      .flatMap((x) => {
        const { right } = x.getBoundingClientRect();
        // Its room is all its box has past its content, its line's 1 px at most aside
        return right > edge - 6
          ? [{ left: right - (x.offsetWidth - x.clientWidth) * z }]
          : [];
      });
    const maps = [...document.querySelectorAll("main .minimap.on canvas")]
      .map((x) => x.getBoundingClientRect())
      .filter(meets);
    return {
      ends,
      from: box.left,
      edge,
      bar: Math.min(edge, ...bars.map((b) => b.left)),
      // Those it would lie on, were it at the bar
      map: maps.map((m) => ({ left: m.left, right: m.right })),
    };
  }, css);

/** The words and the controls the tab lies on. */
const covered = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".edgetab")!;
    const box = el.getBoundingClientRect();
    const walk = document.createTreeWalker(
      document.querySelector("main")!,
      NodeFilter.SHOW_TEXT
    );
    const out: string[] = [];
    const y = (box.top + box.bottom) / 2;
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const range = new Range();
      range.selectNodeContents(n);
      for (const b of range.getClientRects()) {
        if (
          b.width > 0 &&
          b.right > box.left + 1 &&
          b.bottom > box.top &&
          b.top < box.bottom &&
          // Drawn there, not cut by what it scrolls in
          document
            .elementsFromPoint(Math.min(b.right - 1, box.left + 3), y)
            .includes(n.parentElement!)
        ) {
          out.push(n.textContent!.trim().slice(0, 40));
        }
      }
    }
    for (const x of document.querySelectorAll(
      "main :is(button, input, [role=button]) svg, main .ck"
    )) {
      const b = x.getBoundingClientRect();
      if (
        x.checkVisibility() &&
        b.width > 0 &&
        b.right > box.left &&
        b.left < box.right &&
        b.bottom > box.top &&
        b.top < box.bottom
      ) {
        out.push(`a control: ${x.outerHTML.slice(0, 60)}`);
      }
    }
    return out;
  });

/** No gap to what's there, and nothing of it covered. */
function flush(at: Awaited<ReturnType<typeof against>>, what: string) {
  const width = at.ends - at.from;
  const under = at.map.filter(
    (m) => m.right > at.bar - width && m.left < at.bar
  );
  const to = Math.min(at.bar, ...under.map((m) => m.left));
  expect(Math.abs(at.ends - to), `${what}: ${JSON.stringify(at)}`).toBeLessThan(
    1.1
  );
}

for (const [width, scale, minimap] of [
  [1440, 1, "auto"],
  [1440, 1.25, "on"],
  [1000, 1, "on"],
] as const) {
  test(`${width}px at ${scale * 100}%, minimaps ${minimap}: at the right the session's tab stands against what's there on every page, at rest, hovered, with a count and in zen`, async ({
    page,
  }) => {
    test.setTimeout(150_000);

    await page.setViewportSize({ width, height: 900 });
    const twelve = Array.from({ length: 12 }, (_, i) => ({
      id: `n${i}`,
      session: "s",
      text: `Note ${i + 1}`,
      at: {},
      created: "2026-11-30T10:00:00Z",
    }));
    await page.route(/\/api\/sessions\?/, (r) =>
      r.fulfill({
        json: { active: "s", sessions: [{ id: "s", notes: 12, open: 12 }] },
      })
    );
    await page.route(/\/api\/notes\?/, (r) =>
      r.request().method() === "GET"
        ? r.fulfill({ json: twelve })
        : r.fallback()
    );
    await page.addInitScript(() =>
      localStorage.setItem(
        "treefy:session-at",
        JSON.stringify({ side: "right", y: 0.4 })
      )
    );
    const tab = page.locator(".edgetab");
    for (const hash of PAGES) {
      await open(page, hash, "dark", undefined, undefined, false, {
        lines: "whole",
        minimap,
        scale,
      });
      await expect(tab).toHaveClass(/right/);
      await expect(tab.locator(".num")).toHaveText("12");
      const hold = async (what: string) => {
        await page.waitForTimeout(500);
        flush(await against(page, ".edgetab"), `${hash}, ${what}`);
      };
      await page.mouse.move(width / 2, 880);
      await page.waitForTimeout(1000);
      await hold("at rest");
      const rest = await against(page, ".edgetab");
      expect(rest.ends - rest.from, hash).toBeCloseTo(14 * scale, 0);
      expect(await covered(page), hash).toEqual([]);
      await page.mouse.wheel(0, 700);
      await hold("scrolled");
      await page.mouse.move(rest.ends - 5, 360);
      const now = await against(page, ".edgetab");
      await page.mouse.move(now.ends - 5, 360);
      await page.waitForTimeout(600);
      const out = await against(page, ".edgetab");
      expect(out.ends - out.from, hash).toBeCloseTo(64 * scale, 0);
      expect(Math.abs(out.ends - now.ends), hash).toBeLessThan(1);
      await page.mouse.move(width / 2, 880);
      await page.keyboard.press("Alt+KeyZ");
      await hold("in zen");
      await page.keyboard.press("Alt+KeyZ");
      // The window it opens: as far from the edge as at the left, over no scrollbar, against a minimap
      await page.keyboard.press("t");
      await page.waitForTimeout(500);
      const dock = await against(page, ".dock");
      const off = Math.min(dock.edge - 16 * scale, dock.bar);
      flush({ ...dock, bar: off }, `${hash}, its window`);
      await page.keyboard.press("Escape");
    }
  });
}
