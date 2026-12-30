import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, overflow } from "./open";
import { test } from "./test";

/** GitHub's mark beside the change's name, in the top bar (ADR-171). */
const STEEP = "entry=branch%3Awt%2Fsteep-alarm";
const HUB = ".onhub";

/** The sample's branch with a PR in the repo, on a GitHub of a company's own, and with `web` one in a repo inside too. */
async function prs(page: Page, web = false) {
  const pr = (repo: string, number: number) => ({
    ...(repo && { repo }),
    id: repo ? `pr:${repo}:${number}` : `pr:${number}`,
    number,
    title: "A reminder a minute before the cup",
    state: "open",
    base: "main",
    head: "wt/steep-alarm",
    entry: "branch:wt/steep-alarm",
    author: "sam",
    created: "2026-11-28T10:00:00Z",
    files: [],
    refs: [],
    additions: 1,
    deletions: 0,
    url: `https://git.tea.example/shop/${repo || "tea-timer"}/pull/${number}`,
  });
  await page.route(/\/api\/prs\?/, async (route) => {
    const g = (repo: string, n: number) => ({
      ...(repo && { repo }),
      base: "main",
      source: "github",
      prs: [pr(repo, n)],
    });
    const inside = route.request().url().includes("inside=1");
    await route.fulfill({
      json: inside ? (web ? [g("web", 3)] : []) : g("", 12),
    });
  });
}
/** The addresses the page asks the server to open in the system's browser: none really is. */
async function outside(page: Page) {
  const asked: string[] = [];
  await page.route("**/api/visit", async (route) => {
    asked.push(route.request().postDataJSON().url);
    await route.fulfill({ status: 204 });
  });
  return asked;
}
/** As treefy app's own window has it: ?app on the address. */
async function inWindow(page: Page) {
  await page.evaluate(() => {
    const u = new URL(location.href);
    u.searchParams.set("app", "1");
    history.replaceState(history.state, "", u);
  });
  await page.reload();
  await page.locator(".topbar").waitFor();
}
const box = async (page: Page, css: string) =>
  (await page.locator(css).first().boundingBox())!;

test("GitHub's mark opens the change's PR in your browser, by a press or Shift and G, on every page that names the change; the app window opens no page of its own", async ({
  page,
}) => {
  await prs(page);
  const asked = await outside(page);
  await open(page, `#review?${STEEP}`);
  await inWindow(page);
  const hub = page.getByRole("button", { name: "Open #12 on GitHub" });
  const PR = "https://git.tea.example/shop/tea-timer/pull/12";
  await hub.click();
  await expect.poll(() => asked).toEqual([PR]);
  let n = 1;
  for (const key of ["2", "3", "4", "7"]) {
    await page.keyboard.press(key);
    await expect(hub).toBeVisible();
    await page.keyboard.press("Shift+KeyG");
    n++;
    await expect.poll(() => asked.length, key).toBe(n);
  }
  expect(new Set(asked)).toEqual(new Set([PR]));
  expect(page.context().pages()).toHaveLength(1);
  // Overview names no change
  await page.keyboard.press("1");
  await expect(hub).toHaveCount(0);
  await page.keyboard.press("2");
  await page.mouse.move(700, 600);
  await hub.hover();
  await expect(page.locator(".keytip")).toHaveText(
    /^Open #12 on GitHub\s*ShiftG$/
  );
});

test("in a tab of your browser, or with no way to it, the PR opens in a new tab", async ({
  page,
}) => {
  await prs(page);
  await page
    .context()
    .route("https://git.tea.example/**", (r) => r.fulfill({ body: "a PR" }));
  const asked = await outside(page);
  await open(page, `#review?${STEEP}`);
  const pressed = async () => {
    const tab = page.context().waitForEvent("page");
    await page.locator(HUB).click();
    expect((await tab).url()).toMatch(/\/pull\/12$/);
    await (await tab).close();
  };
  await pressed();
  expect(asked).toEqual([]);
  await page.unroute("**/api/visit");
  await page.route("**/api/visit", (r) => r.fulfill({ status: 500 }));
  await inWindow(page);
  await pressed();
});

test("PRs in several repos: a menu of them by repo and number, in the order they merge, by the key and the keys too", async ({
  page,
}) => {
  await prs(page, true);
  const asked = await outside(page);
  await open(page, `#review?${STEEP}`);
  await inWindow(page);
  await page
    .getByRole("button", { name: "Open one of its PRs on GitHub" })
    .click();
  const rows = page.locator(".menu .mi");
  await expect(rows).toHaveText(["web #3", "tea-timer #12"]);
  await rows.first().click();
  await expect(page.locator(".menu")).toHaveCount(0);
  await expect
    .poll(() => asked)
    .toEqual(["https://git.tea.example/shop/web/pull/3"]);
  await page.keyboard.press("Shift+KeyG");
  await expect(rows).toHaveCount(2);
  await page.keyboard.press("s");
  await page.keyboard.press("s");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect
    .poll(() => asked.at(-1))
    .toBe("https://git.tea.example/shop/tea-timer/pull/12");
  // A phone's bar has no room for the mark; a keyboard's key has the menu there too
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(HUB)).toBeHidden();
  await page.keyboard.press("Shift+KeyG");
  await expect(rows.first()).toBeVisible();
  expect(await overflow(page)).toEqual([]);
});

test("a change with no PR has no button, and the key says so; nothing else in the bar moves as one comes", async ({
  page,
}) => {
  await open(page, `#review?${STEEP}`);
  await expect(page.locator(HUB)).toHaveCount(0);
  await page.keyboard.press("Shift+KeyG");
  await expect(page.locator(".toast")).toHaveText(
    "This change has no PR on GitHub"
  );
  const beside = async () => [
    (await page.locator(".bar .switch").last().boundingBox())!.x,
    (await box(page, ".search")).x,
    (await box(page, ".search")).width,
    (await box(page, ".timer")).x,
    (await box(page, ".syncb")).x,
  ];
  const was = await beside();
  await prs(page);
  await page.reload();
  await expect(page.locator(HUB)).toBeVisible();
  await expect(page.locator(".timer")).toHaveText("0m");
  expect(await beside()).toEqual(was);
});

for (const theme of ["dark", "light"] as const) {
  for (const width of [390, 600, 768, 901, 1024, 1440, 2560]) {
    test(`${width}px ${theme}: GitHub's mark beside the name, all of the bar in the window and no button squeezed; a phone's bar goes without it`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await prs(page);
      await open(page, `#review?${STEEP}`, theme);
      await expect(page.locator(".switch .prmk")).toBeVisible();
      expect(await overflow(page)).toEqual([]);
      if (width === 390) {
        await expect(page.locator(HUB)).toBeHidden();
        return;
      }
      const all = await page
        .locator(".bar :is(.switch, .search, .timer, .iconbtn)")
        .evaluateAll((els) =>
          els.map((x) => x.getBoundingClientRect().toJSON())
        );
      expect(all.at(-1).right).toBeLessThanOrEqual(width);
      all.slice(1).forEach((b, i) => {
        expect(b.left).toBeGreaterThanOrEqual(all[i].right);
      });
      // Its icon, some of its name and its arrows
      expect(all[1].width).toBeGreaterThan(70);
      for (const b of await page.locator(".bar .iconbtn").all()) {
        expect(
          await b.evaluate((el) => el.offsetWidth === el.offsetHeight)
        ).toBe(true);
      }
      if (width === 1440) {
        await page.locator(".topbar").hover({ position: { x: 850, y: 24 } });
        await expect(page.locator(".syncb")).not.toHaveClass(/busy/);
        // The tick of a sync just over is gone
        await page.waitForTimeout(1500);
        await expect(page.locator(".topbar")).toHaveScreenshot(
          `bar-${theme}.png`
        );
      }
    });
  }
}
