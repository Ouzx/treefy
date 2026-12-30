import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, overflow } from "./open";
import { test } from "./test";

/** The time spent on a change, in the top bar, and the timesheet behind it (ADR-162), on a clock the check moves. */
const REVIEW = "#review?entry=branch%3Awt%2Fsteep-alarm";
const at = (page: Page, minute: number) =>
  page.clock.setFixedTime(new Date(Date.UTC(2026, 11, 1, 12, minute)));
/** You move the pointer, a sign you're there. */
let x = 700;
const move = async (page: Page) => {
  x = x === 700 ? 720 : 700;
  await page.mouse.move(x, 500);
};
const front = (page: Page, on: boolean) =>
  page.evaluate(
    (type) => void dispatchEvent(new Event(type)),
    on ? "focus" : "blur"
  );

test("a pause of four minutes counts, one of six doesn't, nor a window behind another; it goes on where it was, and the sheet has it", async ({
  page,
}) => {
  await open(page, REVIEW);
  const timer = page.locator(".timer");
  await expect(timer).toHaveText("0m");
  await move(page);
  await at(page, 4);
  await move(page);
  await expect(timer).toHaveText("4m");
  await at(page, 10);
  await move(page);
  await at(page, 11);
  await move(page);
  await expect(timer).toHaveText("5m");
  // To another window: the minute till then is in, the ones there aren't, whatever moves over this one
  await at(page, 12);
  await front(page, false);
  await expect(timer).toHaveText("6m");
  await at(page, 14);
  await move(page);
  await at(page, 16);
  await front(page, true);
  await expect(timer).toHaveText("6m");
  await at(page, 17);
  await move(page);
  await expect(timer).toHaveText("7m");
  // On the Wizard and in Diff it is the same change; on Overview none is open
  await page.keyboard.press("3");
  await expect(page.locator(".wizard")).toBeVisible();
  await expect(timer).toHaveText("7m");
  await page.keyboard.press("1");
  await expect(page.locator(".ix")).toBeVisible();
  await expect(timer).toHaveText("--m");
  await at(page, 19);
  await move(page);
  await page.keyboard.press("2");
  await expect(timer).toHaveText("7m");
  await timer.click();
  await expect(page.locator(".ts-row")).toHaveCount(1);
  await expect(page.locator(".ts-row b")).toHaveText("7m");
  await expect(page.locator(".ts-day.today .ts-ms")).toHaveText("7m");
  await expect(timer).toHaveText("--m");
  // A press opens the change again
  await page.locator(".ts-open").click();
  await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Fsteep-alarm/);
});

test("it always stands in the bar, and nothing beside it moves for what it says: no change open, one, or a hundred hours of one (ADR-170)", async ({
  page,
}) => {
  await open(page, "#overview");
  const timer = page.locator(".timer");
  await expect(timer).toHaveText("--m");
  const beside = async () => {
    const at = async (css: string) =>
      (await page.locator(css).first().boundingBox())!.x;
    return [await at(".topbar .search"), await at(".syncb")];
  };
  const was = await beside();
  await page.keyboard.press("2");
  await expect(timer).toHaveText("0m");
  expect(await beside()).toEqual(was);
  for (const said of ["59m", "1h 05m", "99h 59m"]) {
    await timer
      .locator(".num")
      .evaluate((el, said) => void (el.textContent = said), said);
    expect(await beside(), said).toEqual(was);
  }
  // With nothing to time, it's the way to the timesheet still
  await page.keyboard.press("1");
  await expect(timer).toHaveText("--m");
  await timer.click();
  await expect(page).toHaveURL(/#time/);
});

for (const [width, theme] of [
  [600, "dark"],
  [768, "light"],
  [901, "dark"],
  [1024, "light"],
  [1440, "dark"],
  [1440, "light"],
  [2560, "dark"],
] as const) {
  test(`${width}px ${theme}: the timer is as near to the search as the buttons to each other, whatever it says, and only the field's right end gives way (ADR-171)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, REVIEW, theme);
    const at = () =>
      page.locator(".bar").evaluate((bar) => {
        const all = [
          ...bar.querySelectorAll(".switch, .search, .timer, .iconbtn"),
        ].map((x) => x.getBoundingClientRect());
        const k = bar.querySelectorAll(".switch").length;
        return {
          // All but the field's right end and the timer's left
          stand: all.flatMap((r, i) =>
            i === k ? [r.left] : i === k + 1 ? [r.right] : [r.left, r.right]
          ),
          gaps: all.slice(k + 1).map((r, i) => r.left - all[k + i]!.right),
          field: all[k]!.width,
        };
      });
    const first = await at();
    const fields: number[] = [];
    for (const said of ["--m", "7m", "45m", "1h 05m", "12h 40m", "99h 59m"]) {
      await page.locator(".timer .num").evaluate((el, said) => {
        el.textContent = said;
      }, said);
      const now = await at();
      for (const gap of now.gaps) {
        expect(gap, said).toBeCloseTo(now.gaps.at(-1)!, 1);
      }
      now.stand.forEach((x, i) =>
        expect(x, `${said}, ${i}`).toBeCloseTo(first.stand[i]!, 1)
      );
      // Its words whole, whatever the time takes of it
      expect(
        await page
          .locator(".search .lbl")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
        said
      ).toBe(0);
      fields.push(now.field);
    }
    // From 7m on, a longer time takes of the field
    expect(fields.slice(1)).toEqual(fields.slice(1).toSorted((a, b) => b - a));
    expect(fields[1]).toBeGreaterThan(fields[3]!);
    expect(await overflow(page)).toEqual([]);
  });
}

test("a clock set back loses at most what it hadn't told yet, and all read after it counts", async ({
  page,
}) => {
  await open(page, REVIEW);
  const timer = page.locator(".timer");
  await expect(timer).toHaveText("0m");
  // Two hours ahead of the computer the server runs on, which refuses what is still to come
  const ahead = Date.now() + 2 * 3_600_000;
  for (const minute of [0, 2, 4]) {
    await page.clock.setFixedTime(new Date(ahead + minute * 60_000));
    await move(page);
  }
  const kept = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && r.url().includes("/api/time") && r.ok()
  );
  for (const minute of [0, 1, 2, 3]) {
    await at(page, minute);
    await move(page);
  }
  await kept;
  await expect(timer).toHaveText("3m");
});

test("a row opens its change by its repo's folder, one let go since connected again", async ({
  page,
}) => {
  const top = process.env.TREEFY_E2E_FERRY!;
  await page.route(/\/api\/timesheet\?/, (route) =>
    route.fulfill({
      json: [
        {
          day: "2026-12-01",
          ms: 65 * 60_000,
          changes: [
            ["wt/local-only", 64 * 60_000],
            ["wt/shared", 20_000],
          ].map(([name, ms]) => ({
            // As it was called then: no repo's name now
            project: "ferry-2",
            top,
            entry: `branch:${name}`,
            name,
            prs: [],
            ms,
          })),
        },
      ],
    })
  );
  await open(page, "#time");
  // One glanced at, under a minute in all, has no row
  await expect(page.locator(".ts-row")).toHaveCount(1);
  await page.locator(".ts-open").click();
  await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Flocal-only/);
  await expect(page.locator(".switch").first()).toHaveText(/ferry$/);
});

/** Made-up weeks: five changes in four repos, one of them in two PRs, the same on each run; `here`, the folder of the repo open. */
async function weeks(page: Page, here = "/work/tea-timer") {
  const changes = [
    ["harbor-api", "wt/tide-window", 118, "A tide window's last minute counts"],
    ["tea-timer", "wt/steep-alarm", 12, "A reminder a minute before the cup"],
    ["harbor-web", "wt/berth-board", 64, "The berth board shows the tide"],
    ["tea-timer", "wt/gone", 0, ""],
    ["ferry", "wt/night-crossing", 31, "A night crossing, and its crew"],
  ] as const;
  await page.route(/\/api\/timesheet\?/, (route) => {
    const days = Array.from({ length: 60 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11, 3 - i));
      const read = changes.flatMap(([project, name, number, title], k) =>
        (i * 7 + k * 3) % 5 < 2
          ? [
              {
                project,
                top: project === "tea-timer" ? here : `/work/${project}`,
                entry: `branch:${name}`,
                name,
                prs: number ? [{ number, title }] : [],
                ms: (((i * 13 + k * 29) % 70) + 4) * 60_000,
              },
            ]
          : []
      );
      return {
        day: d.toISOString().slice(0, 10),
        ms: read.reduce((n, c) => n + c.ms, 0),
        changes: read,
      };
    });
    return route.fulfill({ json: days.reverse() });
  });
}

test("the keys turn the weeks and walk the changes; a branch deleted since keeps its time and opens nothing", async ({
  page,
}) => {
  await weeks(page, join(process.env.TREEFY_E2E_TEAPOT!, "../tea-timer"));
  await open(page, "#time");
  await expect(page.locator("h1")).toHaveText("This week");
  await page.keyboard.press("q");
  await expect(page.locator("h1")).toHaveText("Last week");
  await page.keyboard.press("e");
  await page.keyboard.press("e");
  await expect(page.locator("h1")).toHaveText("This week");
  const gone = page.locator(".ts-row", { hasText: "wt/gone" });
  await expect(gone).toContainText("no longer here");
  await expect(gone).not.toHaveClass(/ts-open/);
  await page.keyboard.press("s");
  await expect(page.locator(".ts-open").first()).toBeFocused();
  // The box finds the page, which has no tab
  await page.keyboard.press("1");
  await page.keyboard.press("Control+k");
  await page.keyboard.type(">timesheet");
  await page.keyboard.press("Enter");
  await expect(page.locator(".timesheet")).toBeVisible();
});

for (const [width, height, theme] of [
  [1440, 900, "dark"],
  [1440, 900, "light"],
  [2560, 1440, "dark"],
  [390, 844, "light"],
] as const) {
  test(`${width}px ${theme}: the timesheet, nothing past the window's edge, at rest once it's there`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await weeks(page);
    await open(page, "#time", theme);
    await expect(page.locator(".ts-row").first()).toBeVisible();
    // By its frames, as a busy machine draws them later than any wait: one that never ended would still be told
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.getAnimations().filter((a) => a.playState === "running")
              .length
        )
      )
      .toBe(0);
    expect(await overflow(page)).toEqual([]);
    await expect(page).toHaveScreenshot(`timesheet-${width}-${theme}.png`);
  });
}
