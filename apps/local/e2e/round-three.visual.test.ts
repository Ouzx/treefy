import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, overflow } from "./open";
import { test } from "./test";

// The third round of the calm app (ADR-170): a change's name whole where there's room, its PR's message in the Wizard, the Wizard's code
// over the whole width, Overview's figures, and Reduce motion

const TITLE =
  "feat(brewing): a reminder a minute before the cup is ready, kept across a restart, and quiet between ten and six for whoever asks";
const STEEP = "entry=branch%3Awt%2Fsteep-alarm";

/** The sample's branch with a PR of a long title, and what its author wrote. */
async function pr(page: Page, title = TITLE) {
  await page.route(/\/api\/prs\?(?!.*inside=1)/, async (route) => {
    const r = await route.fetch();
    if (r.status() !== 200) {
      return route.fulfill({ response: r });
    }
    const g = (await r.json()) as { source: string; prs: { head: string }[] };
    g.source = "github";
    g.prs = g.prs.map((p) =>
      p.head === "wt/steep-alarm"
        ? {
            ...p,
            id: "pr:12",
            number: 12,
            state: "open",
            title,
            url: "https://example.com/12",
          }
        : p
    );
    await route.fulfill({ response: r, json: g });
  });
  await page.route(/\/api\/pr\?/, (r) =>
    r.fulfill({ json: { body: "## Why\n\nThe tea was bitter.\n" } })
  );
}
/** Whether an element's words are cut, across or down. */
const cut = (page: Page, css: string) =>
  page
    .locator(css)
    .first()
    .evaluate(
      (el) =>
        el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1
    );

for (const [width, height] of [
  [1440, 900],
  [2560, 1440],
  [390, 844],
] as const) {
  test(`${width}px: the Wizard's side has the PR's title whole, under its number; its message is over the bar, clear of the cards and the scrollbar, by its handle, Shift and P, Esc`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await pr(page);
    await open(
      page,
      `#wizard?${STEEP}&step=0`,
      "dark",
      undefined,
      undefined,
      false,
      {}
    );
    const title = page.locator(".wside .chn-here > b");
    await expect(title).toHaveText(TITLE);
    expect(await cut(page, ".wside .chn-here > b")).toBe(false);
    const number = (await page.locator(".wside .chn-id").boundingBox())!;
    expect(number.y + number.height).toBeLessThanOrEqual(
      (await title.boundingBox())!.y + 1
    );
    const handle = page.locator(".wizard .rtell");
    const at = (await handle.boundingBox())!;
    const bar = (await page.locator(".wnav").boundingBox())!;
    expect(at.y + at.height).toBeLessThanOrEqual(bar.y + 1);
    if (width > 900) {
      for (const card of await page.locator(".wcard > *").all()) {
        const r = (await card.boundingBox())!;
        expect(r.x + r.width).toBeLessThanOrEqual(at.x);
      }
      expect(at.x + at.width).toBeLessThanOrEqual(
        await page
          .locator(".wmain")
          .evaluate(
            (el) =>
              el.getBoundingClientRect().left +
              el.clientWidth * Number(document.documentElement.style.zoom || 1)
          )
      );
    }
    await page.keyboard.press("Shift+KeyP");
    const words = page.locator(".rmsg");
    await expect(words).toContainText("The tea was bitter.");
    expect(await overflow(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(words).toHaveCount(0);
    await handle.click();
    await expect(words).toBeVisible();
    await handle.click();
    await expect(words).toHaveCount(0);
  });
}

test("with no PR the Wizard has no handle, and Shift and P says so", async ({
  page,
}) => {
  await open(
    page,
    `#wizard?${STEEP}&step=0`,
    "dark",
    undefined,
    undefined,
    false,
    {}
  );
  await expect(page.locator(".rtell")).toHaveCount(0);
  await page.keyboard.press("Shift+KeyP");
  await expect(page.locator(".toast")).toHaveText(
    "This change has no PR message"
  );
});

test("the bar's change switcher: its title and branch whole while there's room, then the branch gives way, then the title; whole in its tooltip", async ({
  page,
}) => {
  const [title, sub] = [".switch:has(.sw-sub) .label", ".switch .sw-sub"];
  await page.setViewportSize({ width: 1440, height: 900 });
  await pr(
    page,
    "feat(accounts): card credentials for the buyers of a tea shop"
  );
  await open(page, `#review?${STEEP}`, "dark", undefined, undefined, false, {});
  expect([await cut(page, title), await cut(page, sub)]).toEqual([
    false,
    false,
  ]);
  await expect(page.locator(".switch:has(.sw-sub)")).toHaveAttribute(
    "title",
    /^#12 feat\(accounts\).* tea shop\n.*wt\/steep-alarm → main$/
  );
  await page.setViewportSize({ width: 1240, height: 900 });
  expect([await cut(page, title), await cut(page, sub)]).toEqual([false, true]);
  const search = (await page.locator(".topbar .search").boundingBox())!.width;
  await page.setViewportSize({ width: 960, height: 900 });
  expect(await cut(page, title)).toBe(true);
  expect((await page.locator(".topbar .search").boundingBox())!.width).toBe(
    search
  );
  expect(await overflow(page)).toEqual([]);
});

test("Overview's figures: each beside its icon, the PRs' three as the others, none cut by its cell or its neighbor", async ({
  page,
}) => {
  for (const width of [1440, 1100, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.route(/\/api\/about\?/, async (route) => {
      const r = await route.fetch();
      if (r.status() !== 200) {
        return route.fulfill({ response: r });
      }
      await route.fulfill({
        response: r,
        json: {
          ...(await r.json()),
          commits: 11_204,
          prs: { open: 13, merged: 1413, closed: 86 },
        },
      });
    });
    await open(page, "#overview");
    await expect(page.locator(".band .fig")).toHaveCount(10);
    // Its icons pop in, a moment larger than they are
    await page
      .locator(".band")
      .evaluate((el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished))
      );
    expect(
      await page.locator(".stat").evaluateAll((cells) =>
        cells.flatMap((cell) => {
          const c = cell.getBoundingClientRect();
          return [...cell.querySelectorAll(".fig-ico svg, .fig")].flatMap(
            (x) => {
              const r = x.getBoundingClientRect();
              return r.left < c.left ||
                r.right > c.right ||
                r.top < c.top ||
                r.bottom > c.bottom
                ? [cell.textContent]
                : [];
            }
          );
        })
      )
    ).toEqual([]);
    // One size for all, and one line
    const sizes = await page
      .locator(".fig-ico svg")
      .evaluateAll((all) => all.map((x) => x.getBoundingClientRect().height));
    expect(new Set(sizes).size).toBe(1);
  }
});

/** What moves from now on, a frame at a time, longer than a blink: its name, and on what. */
const watch = (page: Page) =>
  page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const look = () => {
      for (const a of document.getAnimations()) {
        const { duration } = a.effect!.getComputedTiming();
        const on = (a.effect as KeyframeEffect).target;
        if (Number(duration) > 1) {
          seen.add(
            `${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? "script"} on ${on?.className}`
          );
        }
      }
      requestAnimationFrame(look);
    };
    look();
  });
const moved = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);

for (const [by, set] of [
  ["the app's own switch", { still: true, picture: "ours", moving: true }],
  ["the system", { picture: "ours", moving: true }],
] as const) {
  test(`Reduce motion, by ${by}: from the first frame nothing moves, on any page, in the dialogs, as zen folds, nor under the pointer; and what a movement told is told`, async ({
    page,
  }) => {
    if (by === "the system") {
      await page.emulateMedia({ reducedMotion: "reduce" });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      // The class is there before anything is drawn
      new MutationObserver((_, me) => {
        if (document.querySelector("#app > *")) {
          Object.assign(window, {
            first: document.documentElement.classList.contains("still"),
          });
          me.disconnect();
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await open(page, "#overview", "dark", undefined, undefined, false, set);
    expect(
      await page.evaluate(() => (window as unknown as { first: boolean }).first)
    ).toBe(true);
    await watch(page);
    await expect(page.locator(".backdrop")).toHaveCount(1);
    await expect(page.locator(".moves")).toHaveCount(0);
    await page.locator(".stat").nth(1).hover();
    await page.locator(".ma svg").first().hover();
    for (const key of [
      "2",
      "d",
      "s",
      "Alt+KeyZ",
      "3",
      "Alt+KeyZ",
      "4",
      "5",
      "6",
      "7",
      "1",
      "p",
    ]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(220);
    }
    await page.getByRole("tab", { name: "Background" }).click();
    await page.locator(".thpick button").nth(2).click();
    await page.waitForTimeout(400);
    await page.getByRole("tab", { name: "Look" }).click();
    await page.locator(".swpick button").nth(1).click();
    await page.locator(".swpick button").nth(0).click();
    await page.keyboard.press("Escape");
    // Scrolled by a key, it's there at once
    await page.keyboard.press("4");
    await page.locator(".chgpane .chg").first().waitFor();
    await page.waitForTimeout(300);
    const top = await page.evaluate(() => {
      const pane = document.querySelector(".chgpane")!;
      const was = pane.scrollTop;
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          code: "ArrowDown",
          key: "ArrowDown",
        })
      );
      return pane.scrollTop - was;
    });
    expect(top).toBe(64);
    // A note sent says so as long as it does with motion, then it's gone
    await page.keyboard.press("s");
    await page.keyboard.press("f");
    await page.keyboard.type("Say why a minute");
    await page.keyboard.press("Enter");
    const box = page.locator(".notebox.sent");
    await expect(box).toBeVisible();
    await page.waitForTimeout(600);
    expect(await box.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await expect(box.locator(".snd-says")).toBeVisible();
    await expect(box).toHaveCount(0);
    // The end of a list, by a light that stands
    await page.keyboard.press("w");
    await page.keyboard.press("w");
    await expect(page.locator(".chg.edge")).toHaveCSS(
      "animation-name",
      "still-edge"
    );
    // Only what stands lit meanwhile, never a movement
    expect((await moved(page)).filter((x) => !x.startsWith("still-"))).toEqual(
      []
    );
  });
}
