import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, overflow } from "./open";
import { test } from "./test";

// Overview of a workspace (ADR-171): its wave and its numbers are every repo's, and a popover says what each has of them
// Last by its name, as it serves one repo more: a worker takes the files in this order, and the switcher's checks see the sample's alone

/** 90 days up to Nov 30, each `every` a repo's commits that day of its own week. */
const days = (...every: number[]) =>
  Array.from({ length: 90 }, (_, d) => every[d % every.length]!);
const REPOS = [
  {
    repo: "",
    commits: 40,
    branches: 1,
    worktrees: 0,
    prs: { open: 0, merged: 0, closed: 0 },
    days: days(0, 0, 0, 1, 0, 0, 0),
  },
  {
    repo: "quay-api",
    commits: 2400,
    branches: 4,
    worktrees: 2,
    prs: { open: 3, merged: 812, closed: 9 },
    days: days(9, 14, 30, 22, 12, 0, 1),
  },
  {
    repo: "quay-web",
    commits: 310,
    branches: 3,
    worktrees: 0,
    prs: { open: 1, merged: 95, closed: 0 },
    days: days(2, 0, 3, 4, 0, 0, 0),
  },
];
const sum = (of: (r: (typeof REPOS)[number]) => number) =>
  REPOS.reduce((n, r) => n + of(r), 0);

/** quay, a workspace of two repos (e2e/setup.ts), its server's numbers made up. */
async function quay(
  page: Page,
  theme?: "light" | "dark",
  fixed = true,
  more?: Record<string, unknown>
) {
  const link = new URL(process.env.TREEFY_E2E_URL!);
  const r = await page.request.post(`${link.origin}/api/projects`, {
    data: { path: process.env.TREEFY_E2E_QUAY },
    headers: { authorization: `Bearer ${link.searchParams.get("key")}` },
  });
  expect(r.ok()).toBe(true);
  await page.route(/\/api\/about\?/, (route) =>
    route.fulfill({
      json: {
        base: "main",
        commits: sum((x) => x.commits),
        branches: sum((x) => x.branches),
        worktrees: sum((x) => x.worktrees),
        prs: { open: 4, merged: 907, closed: 9 },
        repos: REPOS,
        related: [],
        contributors: [{ name: "Sam Lee", commits: 12 }],
        pulse: {
          to: "2026-11-30T10:00:00.000Z",
          days: Array.from({ length: 90 }, (_, d) => sum((x) => x.days[d]!)),
        },
      },
    })
  );
  await open(page, "#overview", theme, "quay", undefined, fixed, more);
  await expect(page.locator(".band .skel")).toHaveCount(0);
}
const rows = (page: Page) => page.locator(".shares .sh-row");

/** Where a day of the wave is, near its foot. */
async function dayAt(page: Page, day: number) {
  const r = (await page.locator(".hero-wave").boundingBox())!;
  return [r.x + (r.width * day) / 89, r.y + r.height - 6] as const;
}

test.describe("a workspace's wave and numbers, 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the wave has a part a repo, and says what each saw on the day under the pointer, the busiest first; nothing over the words above it", async ({
    page,
  }) => {
    await quay(page);
    const wave = page.locator(".hero-wave");
    await expect(wave).toHaveAttribute(
      "aria-label",
      /^[\d,]+ commits in 3 repos in 90 days$/
    );
    await expect(wave.locator(".hw-fill.hw-repo")).toHaveCount(3);
    // Day 87 of the 90, Nov 28, is the fourth of its week: each repo made some
    await page.mouse.move(...(await dayAt(page, 87)));
    await expect(page.locator(".sh-head")).toHaveText("Nov 2827 commits");
    await expect(rows(page)).toHaveText(["quay-api22", "quay-web4", "quay1"]);
    await expect(page.locator(".hw-dot")).toHaveCount(3);
    await page.mouse.move(...(await dayAt(page, 88)));
    await expect(page.locator(".sh-head")).toHaveText("Nov 2912 commits");
    await expect(rows(page)).toHaveText(["quay-api12"]);
    // Under the wave, inside the window
    const hero = (await page.locator(".hero").boundingBox())!;
    const pop = (await page.locator(".shares").boundingBox())!;
    expect(pop.y).toBeGreaterThanOrEqual(hero.y + hero.height);
    expect(pop.x + pop.width).toBeLessThanOrEqual(1440);
    expect(await overflow(page)).toEqual([]);
    await page.mouse.move(hero.x + hero.width / 2, hero.y + 10);
    await expect(page.locator(".shares")).toHaveCount(0);
  });

  test("a number is every repo's, and each has its share under the pointer, the most first; the ones with nothing in one quiet line", async ({
    page,
  }) => {
    await quay(page);
    const commits = page.locator(".stat", { hasText: "Commits" });
    await expect(commits.locator(".v")).toHaveText("2,750");
    await commits.hover();
    await expect(page.locator(".sh-head")).toHaveText("Commits2,750");
    await expect(rows(page)).toHaveText([
      "quay-api2,400",
      "quay-web310",
      "quay40",
    ]);
    await expect(page.locator(".sh-quiet")).toHaveText("on each repo's base");
    await page.locator(".fig[data-pr=merged]").hover();
    await expect(page.locator(".sh-head")).toHaveText(
      "Pull requests merged907"
    );
    await expect(rows(page)).toHaveText(["quay-api812", "quay-web95"]);
    await expect(page.locator(".sh-quiet")).toHaveText("Nothing from quay");
    // What the page counts itself: the docs of both repos inside it, and a branch in two of them, one change
    await page.locator(".stat", { hasText: "Tree docs" }).hover();
    await expect(rows(page)).toHaveText(["quay-api1", "quay-web1"]);
    await page.locator(".stat", { hasText: "Open changes" }).hover();
    await expect(page.locator(".sh-head")).toHaveText("Open changes3");
    await expect(rows(page)).toHaveText(["quay-api2", "quay-web2"]);
    await expect(page.locator(".sh-quiet").last()).toHaveText(
      "One in several repos counts in each"
    );
    await page.mouse.move(720, 20);
    await expect(page.locator(".shares")).toHaveCount(0);
  });

  test("by the keyboard: Tab on a number shows its shares, the arrows go along the wave's days, Esc takes them away", async ({
    page,
  }) => {
    await quay(page);
    const wave = page.locator(".hero-wave");
    // From the search field's side, as Tab comes to it
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      if (await wave.evaluate((el) => el === document.activeElement)) {
        break;
      }
    }
    await expect(wave).toBeFocused();
    await expect(page.locator(".sh-head")).toContainText("Nov 30");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(page.locator(".sh-head")).toHaveText("Nov 2827 commits");
    await expect(wave).toHaveAttribute(
      "aria-valuetext",
      "Nov 28: 27 commits. quay-api 22, quay-web 4, quay 1"
    );
    const docs = page.locator(".stat", { hasText: "Tree docs" });
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      if (await docs.evaluate((el) => el === document.activeElement)) {
        break;
      }
    }
    await expect(docs).toBeFocused();
    await expect(docs).toHaveAccessibleName(
      "Tree docs, 2: quay-api 1, quay-web 1"
    );
    await expect(page.locator(".sh-head")).toHaveText("Tree docs2");
    await page.keyboard.press("Escape");
    await expect(page.locator(".shares")).toHaveCount(0);
  });

  test("with less motion asked for, the popover is there at once and jumps to the next number", async ({
    page,
  }) => {
    await quay(page, "dark", false, { still: true, picture: "none" });
    await page.locator(".stat", { hasText: "Commits" }).hover();
    await expect(page.locator(".shares")).toBeVisible();
    await page.locator(".stat", { hasText: "Branches" }).hover();
    await expect(page.locator(".sh-head")).toHaveText("Branches8");
    expect(
      await page.locator(".shares").evaluate((el) =>
        el
          .getAnimations({ subtree: true })
          .map((a) => Number(a.effect!.getComputedTiming().duration))
          .filter((ms) => ms > 1)
      )
    ).toEqual([]);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: the wave and its popover, as they looked`, async ({
      page,
    }) => {
      await quay(page, theme);
      await page.waitForTimeout(1200);
      await page.mouse.move(...(await dayAt(page, 73)));
      await page.waitForTimeout(700);
      await expect(page).toHaveScreenshot(`shares-${theme}.png`, {
        clip: { x: 0, y: 70, width: 1440, height: 380 },
      });
    });
  }
});

test.describe("a workspace's wave and numbers on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a tap on a day or a number says its shares inside the screen, a tap elsewhere takes them away", async ({
    page,
  }) => {
    await quay(page);
    const pop = page.locator(".shares");
    const inside = async () => {
      const r = (await pop.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(390);
    };
    await page.touchscreen.tap(...(await dayAt(page, 87)));
    await expect(page.locator(".sh-head")).toHaveText("Nov 2827 commits");
    await inside();
    await page.locator(".stat", { hasText: "Worktrees" }).tap();
    await expect(page.locator(".sh-head")).toHaveText("Worktrees2");
    await expect(page.locator(".sh-quiet")).toHaveText(
      "Nothing from quay, quay-web"
    );
    await expect(page.locator(".hw-day")).toHaveCount(0);
    await inside();
    await page.locator(".hero h1").tap();
    await expect(pop).toHaveCount(0);
  });
});
