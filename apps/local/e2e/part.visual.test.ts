import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { savePrereview, saveTour } from "../shared/notes";
import { open, rests } from "./open";
import { test } from "./test";

// A Wizard step draws the part of a file it names (ADR-174): the attic's first jar, a new file of 260 lines, named by three steps
const FILE = "attic/jars0/jar0.ts";
const entry = () => `commit:${process.env.TREEFY_E2E_ATTIC}`;
const start = async (page: Page, step: number, more = {}) => {
  saveTour(join(process.env.TREEFY_E2E_HOME!, "tea-timer", ".git/treefy"), {
    entry: entry(),
    intro: "The jars.",
    steps: [
      { at: { file: FILE, lines: [100, 120] }, text: "Some.", title: "Some" },
      { at: { file: FILE, symbol: "jar200" }, text: "One.", title: "One" },
      { at: { file: FILE }, text: "All.", title: "All" },
    ],
    title: "Jars",
    written: "2026-12-01T10:00:00Z",
  });
  await open(
    page,
    `#wizard?entry=${encodeURIComponent(entry())}&step=${step}`,
    "dark",
    undefined,
    undefined,
    false,
    more
  );
  await rests(page);
};
/** The numbers of the lines drawn, the first and the last, and what the rows that open the rest say. */
const seen = (page: Page) =>
  page.locator(".wmain .chg").evaluate((c) => ({
    lines: [
      ...new Set(
        [...c.querySelectorAll<HTMLElement>(".cl")].map((x) =>
          Number(x.dataset.line)
        )
      ),
    ]
      .filter((_, i, all) => i === 0 || i === all.length - 1)
      .join("-"),
    rows: [...c.querySelectorAll(".cpart")].map((x) => x.textContent),
  }));

test("a step draws the lines or the function it names, each side of the rest a press away; one that names none, all of it", async ({
  page,
}) => {
  await start(page, 0);
  expect(await seen(page)).toEqual({
    lines: "100-120",
    rows: ["↑99 lines of this change", "↓140 lines of this change"],
  });
  await expect(page.locator(".wmain .chg .where")).toContainText(
    "only lines 100–120"
  );
  // Opened above, what's read stays where it is, and what's under it stays shut
  const line = page.locator('.wmain .cl[data-line="110"]');
  const was = (await line.boundingBox())!.y;
  await page.locator(".cpart.up").click();
  await expect(page.locator(".cpart")).toHaveCount(1);
  await rests(page);
  expect(Math.abs((await line.boundingBox())!.y - was)).toBeLessThan(2);
  await page.locator(".wlist .wi").nth(1).click();
  await rests(page);
  expect(await seen(page)).toEqual({
    lines: "201",
    rows: ["↑200 lines of this change", "↓59 lines of this change"],
  });
  await page.locator(".wlist .wi").nth(2).click();
  await rests(page);
  expect((await seen(page)).rows).toEqual([]);
  // The whole file, by its key, on a step that names a part
  await page.locator(".wlist .wi").nth(0).click();
  await page.keyboard.press("Alt+KeyV");
  await expect(page.locator(".cpart")).toHaveCount(0);
});

test("the Lab has it in the steps after a file's first, or in none", async ({
  page,
}) => {
  await start(page, 0, { stepPart: "later" });
  expect((await seen(page)).rows).toEqual([]);
  await page.locator(".wlist .wi").nth(1).click();
  await rests(page);
  expect((await seen(page)).lines).toBe("201");
  await start(page, 1, { stepPart: "never" });
  expect((await seen(page)).rows).toEqual([]);
});

test("the find goes to a line a step leaves out", async ({ page }) => {
  await start(page, 0);
  await page.keyboard.press("Control+KeyF");
  await page.keyboard.type("jar250 =");
  await page.keyboard.press("Enter");
  await expect(page.locator('.wmain .cl[data-line="251"]')).toBeInViewport();
});

test("a find's whole card is the step's alone, and your agent's call is marked once, on its own lines, as the rest is opened", async ({
  page,
}) => {
  savePrereview(
    join(process.env.TREEFY_E2E_HOME!, "tea-timer", ".git/treefy"),
    {
      entry: entry(),
      steps: [
        {
          at: { file: FILE, lines: [110, 112] },
          call: "?",
          text: "Look.",
          title: "These three",
        },
      ],
      title: "Pre-review",
      written: "2026-12-01T10:00:00Z",
    }
  );
  await start(page, 0);
  const marked = () =>
    page
      .locator(".wmain .cl:has(> .lcall)")
      .evaluateAll((all) => all.map((x) => (x as HTMLElement).dataset.line));
  await expect.poll(marked).toEqual(["110"]);
  await page.locator(".cpart.down").click();
  await expect(page.locator(".cpart")).toHaveCount(1);
  expect(await marked()).toEqual(["110"]);
  await page.locator(".cpart.up").click();
  await expect(page.locator(".cpart")).toHaveCount(0);
  await expect(page.locator('.wmain .cl[data-line="110"]')).toBeInViewport();
  expect(await marked()).toEqual(["110"]);
  // The find in one step, then the next
  await page.keyboard.press("Control+KeyF");
  await page.keyboard.type("jar250 =");
  await page.keyboard.press("Enter");
  await expect(page.locator('.wmain .cl[data-line="251"]')).toBeInViewport();
  await page.keyboard.press("Escape");
  await page.locator(".wlist .wi").nth(1).click();
  await rests(page);
  expect((await seen(page)).lines).toBe("201");
});

test("with no tour, nothing is left out", async ({ page }) => {
  await open(
    page,
    `#wizard?entry=${encodeURIComponent(entry())}&step=0`,
    "dark",
    undefined,
    undefined,
    false,
    {}
  );
  const steps = await page.locator(".wlist .wi").count();
  for (let i = 0; i < Math.min(steps, 6); i++) {
    await page.locator(".wlist .wi").nth(i).click();
    await rests(page);
    await expect(page.locator(".cpart")).toHaveCount(0);
  }
});

for (const how of ["first come to", "come back to"]) {
  test(`your agent commits as you read a function in a step ${how}: what you read stays where it is`, async ({
    page,
  }) => {
    const repo = join(process.env.TREEFY_E2E_HOME!, "tea-timer");
    const git = (...args: string[]) =>
      execFileSync("git", [
        "-C",
        repo,
        "-c",
        "user.name=Sample",
        "-c",
        "user.email=sample@example.com",
        ...args,
      ]);
    const file = "src/brew.ts";
    const long = (name: string) =>
      `export function ${name}() {\n${Array.from({ length: 120 }, (_, i) => `  const ${name}${i} = ${i};`).join("\n")}\n}\n`;
    const branch = `wt/part-${how.replaceAll(" ", "-")}`;
    const at = String(git("rev-parse", "--abbrev-ref", "HEAD")).trim();
    git("checkout", "-q", "-b", branch, "main");
    try {
      const was = readFileSync(join(repo, file), "utf-8");
      writeFileSync(
        join(repo, file),
        `${was}\n${["one", "two", "three"].map(long).join("\n")}`
      );
      git("commit", "-qam", "feat: three long ones");
      saveTour(join(repo, ".git/treefy"), {
        entry: `branch:${branch}`,
        intro: "Two of them.",
        steps: ["one", "two"].map((symbol) => ({
          at: { file, symbol },
          text: "Read it.",
          title: symbol,
        })),
        title: "Long ones",
        written: "2026-12-01T10:00:00Z",
      });
      await open(
        page,
        `#wizard?entry=${encodeURIComponent(`branch:${branch}`)}&step=0`,
        "dark",
        undefined,
        undefined,
        false,
        {}
      );
      if (how === "come back to") {
        for (const i of [1, 0]) {
          await page.locator(".wlist .wi").nth(i).click();
          await rests(page);
        }
      }
      const pane = page.locator(".wmain");
      await expect(page.locator(".cpart")).not.toHaveCount(0);
      await pane.evaluate((el) => el.scrollTo(0, 900));
      await rests(page);
      const top = () => pane.evaluate((el) => Math.round(el.scrollTop));
      expect(await top()).toBe(900);
      const read = page.waitForResponse(
        (r) => r.url().includes("/api/review") && r.ok()
      );
      writeFileSync(join(repo, "another.txt"), "x\n");
      git("add", "another.txt");
      git("commit", "-qm", "chore: another file");
      await read;
      await page.waitForTimeout(1200);
      expect(await top()).toBe(900);
    } finally {
      git("checkout", "-q", "-f", at);
      git("branch", "-qD", branch);
    }
  });
}
