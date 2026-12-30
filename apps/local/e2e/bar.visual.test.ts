import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, overflow } from "./open";
import { test } from "./test";

/** GitHub's mark beside the change's name, in the top bar (ADR-171). */
const STEEP = "entry=branch%3Awt%2Fsteep-alarm";
const HUB = ".onhub";

const PR_IN = (repo: string, number: number) => ({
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
/** The sample's branch with a PR in the repo, on a GitHub of a company's own, and with `web` one in a repo inside too. */
async function prs(page: Page, web = false) {
  await page.route(/\/api\/prs\?/, async (route) => {
    const g = (repo: string, n: number) => ({
      ...(repo && { repo }),
      base: "main",
      source: "github",
      prs: [PR_IN(repo, n)],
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

test("in the app window every link out goes to your browser: the PRs page's button and its key, a PR's words, by the middle button too; no tab opens, and one that didn't open is said", async ({
  page,
}) => {
  await prs(page);
  await page.route(/\/api\/pr\?/, (r) =>
    r.fulfill({
      json: {
        body: "## Why\n\nSee [the kettle](https://tea.example/kettle) or [write](mailto:sam@tea.example), <a href='file:///etc/passwd'>this</a>",
      },
    })
  );
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const asked = await outside(page);
  await open(page, `#prs?pr=${encodeURIComponent("pr:12")}`);
  await inWindow(page);
  const PR = "https://git.tea.example/shop/tea-timer/pull/12";
  await page.locator(`a[href="${PR}"]`).first().click();
  await expect.poll(() => asked).toEqual([PR]);
  await page.keyboard.press("Shift+KeyG");
  await expect.poll(() => asked).toEqual([PR, PR]);
  await page.keyboard.press("2");
  await expect(page.locator(".blk").first()).toBeVisible();
  await page.getByRole("button", { name: "Read the message" }).click();
  const kettle = page.getByRole("link", { name: "the kettle" });
  await kettle.click();
  await kettle.click({ button: "middle" });
  await kettle.click({ modifiers: ["Control"] });
  await expect
    .poll(() => asked.slice(2))
    .toEqual(Array.from({ length: 3 }, () => "https://tea.example/kettle"));
  // Words a PR's author wrote make a link to a web page or mail, never to a file
  await expect(page.locator('a[href^="file:"]')).toHaveCount(0);
  expect(page.context().pages()).toHaveLength(1);
  await page.unroute("**/api/visit");
  await page.route("**/api/visit", (r) => r.fulfill({ status: 502 }));
  await kettle.click();
  await expect(page.locator(".toast")).toHaveText(
    "Your browser didn't open. The address is copied: https://tea.example/kettle"
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "https://tea.example/kettle"
  );
  expect(page.context().pages()).toHaveLength(1);
});

test("a link in your agent's words on a line goes to your browser too, and leaves the card as it is", async ({
  page,
}) => {
  const asked = await outside(page);
  await page.route(/\/api\/prereview\?/, (r) =>
    r.fulfill({
      json: {
        entry: "branch:wt/steep-alarm",
        title: "",
        steps: [
          {
            title: "Too soon",
            call: "?",
            at: { file: "src/timer.ts", lines: [1, 2] },
            text: "As [the kettle](https://tea.example/kettle) has it",
          },
        ],
        written: "2026-11-28T10:00:00Z",
      },
    })
  );
  await open(page, `#diff?${STEEP}`);
  await inWindow(page);
  const card = page.locator('.chg[data-hunk^="src/timer.ts"]').first();
  await card.locator("button.call").first().click();
  const link = page.locator(".cpop a", { hasText: "the kettle" }).first();
  await link.click();
  await expect.poll(() => asked).toEqual(["https://tea.example/kettle"]);
  expect(page.context().pages()).toHaveLength(1);
  await expect(card).toHaveClass(/open/);
});

test("a snapshot page, which has no server, opens its links in a new tab, whatever its address says", async ({
  page,
}) => {
  const out = join(process.env.TREEFY_E2E_TEAPOT!, "../links.html");
  execFileSync("bun", [
    join(import.meta.dirname, "../snapshot.ts"),
    "--out",
    out,
    join(out, "../tea-timer"),
  ]);
  // As one of a repo on GitHub, where the sample is on none
  await page.addInitScript(
    (pr) => {
      let held: { projects: Record<string, { prs?: unknown }> };
      Object.defineProperty(window, "TREEFY_SNAPSHOT", {
        get: () => held,
        set: (v: typeof held) => {
          for (const p of Object.values(v.projects)) {
            p.prs = { base: "main", source: "github", prs: [pr] };
          }
          held = v;
        },
      });
    },
    PR_IN("", 12)
  );
  await page
    .context()
    .route("https://git.tea.example/**", (r) => r.fulfill({ body: "a PR" }));
  for (const search of ["", "?app=1"]) {
    await page.goto(`file://${out}${search}`);
    await page.locator(".bar").waitFor();
    await page.evaluate(() =>
      localStorage.setItem("treefy:settings", JSON.stringify({ toured: true }))
    );
    await page.reload();
    await page.locator(".bar").waitFor();
    const opened = async (link: string) => {
      const tab = page.context().waitForEvent("page");
      await page.locator(link).first().click();
      expect((await tab).url(), search).toMatch(/\/pull\/12$/);
      await (await tab).close();
    };
    await page.keyboard.press("5");
    await page.locator(".plist").getByText("#12").first().click();
    await opened('.prside a[href$="/pull/12"]');
    await page.locator('.prside [data-keys="open"]').click();
    await opened(HUB);
  }
});

test("in a tab of your browser the PR and every link open in a new tab, as ever", async ({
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
  await page.goto(page.url().replace(/#.*/, "#prs?pr=pr%3A12"));
  const link = page.locator('.prside a[href$="/pull/12"]').first();
  const tab = page.context().waitForEvent("page");
  await link.click();
  expect((await tab).url()).toMatch(/\/pull\/12$/);
  expect(asked).toEqual([]);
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
  // The menu takes the keys a moment after it shows
  await expect(async () => {
    await page.keyboard.press("s");
    await expect(rows.first()).toBeFocused({ timeout: 100 });
  }).toPass();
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
