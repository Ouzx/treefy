import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { drawn, open, overflow, rests } from "./open";
import { test } from "./test";

const card = (page: Page) => page.locator(".pk");
const head = (page: Page) => page.locator(".pk-h");
/** What a peek must leave as it was: where the page is, what it scrolled to, and what has the keys. */
const page$ = (page: Page) =>
  page.evaluate(() => ({
    at: location.hash,
    scrolls: [...document.querySelectorAll("*")].flatMap((x) =>
      x.scrollTop && !x.closest(".pk") ? [x.scrollTop] : []
    ),
    focus: document.activeElement?.textContent?.slice(0, 40),
  }));

/** The sample's own checkout, a doc of it with references in its words, put back after. */
const tea = () => join(process.env.TREEFY_E2E_TEAPOT!, "../tea-timer");
const brew = () => join(tea(), "docs/brew.md");
let was = "";

test.beforeEach(() => {
  was = readFileSync(brew(), "utf-8");
  writeFileSync(
    brew(),
    `${was.trimEnd()} It runs in \`src/timer.ts#steep\` for as long as \`src/teas.ts#teaOf\` says, and what it says then is [[docs/notify]], above all [[docs/notify#a chime]]; an old name, \`src/timer.ts#boil\`, is gone.\n`
  );
});

test.afterEach(() => writeFileSync(brew(), was));

// Docs says a reference by its symbol and a link by its doc's title, as Review does; Files as the file has them
for (const [where, hash, code, link] of [
  ["Docs", "#docs?doc=docs%2Fbrew.md", "steep", "Telling you it's ready"],
  ["Files", "#files?file=docs%2Fbrew.md", "src/timer.ts#steep", "docs/notify"],
] as const) {
  test(`${where}: a code reference opens in place at its symbol, and Esc gives the page back as it was`, async ({
    page,
  }) => {
    await open(page, hash);
    const ref = page.locator(".prose .s-chip[data-is=code]", {
      hasText: new RegExp(`(?:^|#)${code}$`),
    });
    await ref.scrollIntoViewIfNeeded();
    const before = await page$(page);
    await ref.click();
    await expect(head(page)).toHaveText("src/timer.tssteep");
    // The symbol's own lines at full strength, colored, the first in sight
    const own = page.locator(".pk-l.hit");
    await expect(own.first()).toContainText("function steep");
    await expect(own.first()).toBeInViewport();
    await expect(own.locator(".src span[style]").first()).toBeVisible();
    expect(await overflow(page)).toEqual([]);
    // Never over what was pressed, which stays lit under it
    const [a, b] = [
      (await ref.boundingBox())!,
      (await card(page).boundingBox())!,
    ];
    expect(a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    // The page's keys do nothing under it
    for (const k of ["s", "w", "d", "ArrowDown", "Shift+ArrowDown"]) {
      await page.keyboard.press(k);
    }
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    expect(await page$(page)).toEqual(before);
  });

  test(`${where}: a link opens the doc's words and its tree in place; a node, then its code, a step further each, and A back`, async ({
    page,
  }) => {
    await open(page, hash);
    const before = await page$(page);
    await page
      .locator(".prose :is(.s-wiki, .hereref)", {
        hasText: new RegExp(`^${link}$`),
      })
      .click();
    await expect(head(page)).toHaveText("Telling you it's ready");
    await expect(card(page)).toContainText("a chime and a note on the screen");
    await card(page).locator(".grp", { hasText: "a chime" }).click();
    await expect(card(page).locator("h3")).toHaveText("a chime");
    await card(page).locator(".s-chip[data-is=code]").click();
    await expect(head(page)).toHaveText("src/notify.tschime");
    await page.keyboard.press("a");
    await expect(card(page).locator("h3")).toHaveText("a chime");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(card(page)).toContainText("a chime and a note on the screen");
    // A press outside closes it alone
    await page.mouse.click(600, 78);
    await expect(card(page)).toHaveCount(0);
    expect((await page$(page)).at).toBe(before.at);
  });
}

test("Overview: a doc its health names opens in place, and Esc gives the page back as it was", async ({
  page,
}) => {
  const loose = join(tea(), "docs/cups.md");
  writeFileSync(
    loose,
    "# The cups\n\n```tree\nThe cups: washed by hand\n└── the blue one ... never lent\n```\n"
  );
  try {
    await open(page, "#overview");
    const doc = page.locator(".health button", { hasText: "docs/cups.md" });
    await expect(page.locator(".hrow.bad")).toContainText(
      "1 doc the root can't reach"
    );
    const before = await page$(page);
    await doc.click();
    await expect(head(page)).toHaveText("The cups");
    await expect(card(page)).toContainText("washed by hand");
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    expect({ ...(await page$(page)), focus: "" }).toEqual({
      ...before,
      focus: "",
    });
    await expect(doc).toBeVisible();
  } finally {
    rmSync(loose);
  }
});

test("a link to a node opens at that node; a symbol that's gone says so over its file", async ({
  page,
}) => {
  await open(page, "#files?file=docs%2Fbrew.md");
  await page.locator(".prose .s-wiki", { hasText: "a chime" }).click();
  await expect(card(page).locator("h3")).toHaveText("a chime");
  await page.keyboard.press("Escape");
  await page
    .locator(".prose .s-chip[data-is=code]", { hasText: "#boil" })
    .click();
  await expect(card(page)).toContainText("boil isn't in this file now.");
  // One opened as the last one leaves is its own, never on its way out with it
  await expect(card(page)).not.toHaveClass(/out/);
  await expect(card(page).locator(".pk-l").first()).toBeVisible();
});

test("the rest of its file is a scroll away, at full strength once you scroll; the page under it stays", async ({
  page,
}) => {
  await open(page, "#files?file=docs%2Fbrew.md");
  await page
    .locator(".prose .s-chip[data-is=code]", { hasText: "#teaOf" })
    .click();
  const other = page.locator(".pk-l:not(.hit) .src", { hasText: /\S/ }).first();
  const shown = () => other.evaluate((x) => getComputedStyle(x).opacity);
  expect(Number(await shown())).toBeLessThan(1);
  await card(page).locator(".pk-lines").hover();
  await page.mouse.wheel(0, -400);
  await expect.poll(shown).toBe("1");
  await expect(page.locator(".pk-l").first()).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
});

test("a name in code: its definition by Ctrl and a click, its uses, W and S down them, Enter to the one picked", async ({
  page,
}) => {
  await open(page, "#files?file=src%2Fbrew.ts");
  await page
    .locator(".vbody .fl .src span", { hasText: /^teaOf$/ })
    .last()
    .click({ modifiers: ["Control"] });
  await expect(page.locator(".pk-l.hit").first()).toContainText("teaOf");
  await page.getByRole("button", { exact: true, name: "Uses" }).click();
  const on = page.locator('.pk-rl[aria-selected="true"]');
  await expect(on).toHaveCount(1);
  const first = await on.textContent();
  await page.keyboard.press("s");
  await expect(on).not.toHaveText(first!);
  await page.keyboard.press("Enter");
  await expect(card(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#files\?file=[^&]+&line=\d+/);
});

for (const [where, hash] of [
  // At its first node, as it would say in the address by itself, later on a busy machine
  [
    "Review",
    "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&node=0",
  ],
  ["the Wizard", "#wizard?entry=branch%3Awt%2Fsteep-alarm&step=0"],
  ["Diff", "#diff?entry=branch%3Awt%2Fsteep-alarm"],
] as const) {
  test(`${where}: a name in a change's code opens in place by Ctrl and a click, no way off the page in it; Esc gives the page back`, async ({
    page,
  }) => {
    await open(page, hash);
    // A use, which opens on the definition: the first of the names was one or the other by which line had its colors first
    const name = page
      .locator(".chg .cl", { hasText: "seconds > SOON" })
      .locator(".src span", { hasText: /^SOON$/ })
      .first();
    await name.waitFor();
    await rests(page);
    await name.scrollIntoViewIfNeeded();
    await rests(page);
    const { at, scrolls } = await page$(page);
    await name.click({ modifiers: ["Control"] });
    await expect(page.locator(".pk-l.hit").first()).toBeVisible();
    await expect(
      card(page).getByRole("button", { name: /^Open it in/ })
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    const now = await page$(page);
    expect([now.at, now.scrolls]).toEqual([at, scrolls]);
  });
}

test("Review: a name pressed as you scroll keeps its peek as the page then says in the address what you read there; a move of yours closes it", async ({
  page,
}) => {
  await open(
    page,
    "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&node=0",
    "dark",
    undefined,
    undefined,
    false
  );
  const at = () => page.evaluate(() => location.hash);
  await drawn(page, "main");
  await rests(page);
  const was = await at();
  // Read under another node than the page opens at
  const name = page
    .locator(".chgpane .chg", { hasText: "timer.ts" })
    .locator(".cl .src span", { hasText: /^(steep|SOON)$/ })
    .first();
  const down = (await name.boundingBox())!.y - 300;
  expect(down).toBeGreaterThan(100);
  // Pressed as soon as the wheel has it in sight, before the address has the node there
  await name.evaluate((el) => {
    const press = () => {
      const r = el.getBoundingClientRect();
      if (r.bottom > innerHeight - 100) {
        return;
      }
      document.removeEventListener("scroll", press, true);
      el.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          clientX: r.left + r.width / 2,
          clientY: r.top + r.height / 2,
          ctrlKey: true,
        })
      );
      Object.assign(window, { pressedAt: location.hash });
    };
    document.addEventListener("scroll", press, true);
  });
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, down);
  await expect.poll(at).not.toBe(was);
  expect(
    await page.evaluate(
      () => (window as unknown as { pressedAt?: string }).pressedAt
    )
  ).toBe(was);
  await page.waitForTimeout(400);
  await expect(page.locator(".pk-l.hit").first()).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#overview";
  });
  await expect(card(page)).toHaveCount(0);
});

for (const [where, hash, row] of [
  ["Files", "#files?file=src%2Ftimer.ts", ".vbody .fl"],
  ["Diff", "#diff?entry=branch%3Awt%2Fsteep-alarm", ".chg .cl"],
] as const) {
  test(`${where}: a name at its own definition opens on its uses at once, calls first, itself left out; Enter or a double click opens one in Files, and Back has the peek as it was (ADR-171)`, async ({
    page,
  }) => {
    await open(page, hash, "dark", undefined, undefined, false, {
      lines: "whole",
    });
    // Each tab the peek ever showed lit, from its first frame
    await page.evaluate(() => {
      const seen = ((window as unknown as { seen: string[] }).seen = []);
      new MutationObserver(() => {
        const on = document.querySelector('.pk-h [aria-pressed="true"]');
        if (on) {
          (seen as string[]).push(on.textContent!);
        }
      }).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    });
    const line = page
      .locator(row, { hasText: /function steep\(/ })
      .last()
      .locator(".src span", { hasText: /^steep$/ });
    await line.scrollIntoViewIfNeeded();
    await line.click({ modifiers: ["Control"] });
    const rows = page.locator(".pk-rl");
    await expect(rows.first()).toBeVisible();
    expect(
      new Set(
        await page.evaluate(
          () => (window as unknown as { seen: string[] }).seen
        )
      )
    ).toEqual(new Set(["Uses"]));
    const texts = await rows.allTextContents();
    expect(texts.some((x) => /function steep/.test(x))).toBe(false);
    const from = texts.findIndex((x) => /import/.test(x));
    expect(texts[0]).not.toMatch(/import/);
    expect(from).toBeGreaterThan(0);
    const at = page.url();
    for (const press of [
      () => rows.nth(1).dblclick(),
      async () => {
        await rows.nth(1).click();
        await page.keyboard.press("Enter");
      },
    ]) {
      await press();
      await expect(page).toHaveURL(/#files\?.*line=\d+/);
      await expect(card(page)).toHaveCount(0);
      await page.keyboard.press("Alt+ArrowLeft");
      await expect(page).toHaveURL(at);
      await expect(page.locator('.pk-rl[aria-selected="true"]')).toHaveText(
        texts[1]!
      );
      await expect(line).toBeInViewport();
    }
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
  });
}

test("F in a peek notes what it shows; the note's box closes before it", async ({
  page,
}) => {
  await open(page, "#files?file=docs%2Fbrew.md");
  await page
    .locator(".prose .s-chip[data-is=code]", { hasText: "#steep" })
    .click();
  await expect(page.locator(".pk-l.hit").first()).toBeVisible();
  await page.keyboard.press("f");
  await expect(page.locator(".notebox textarea")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".notebox")).toHaveCount(0);
  await expect(card(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  for (const width of [390, 1024, 1440, 2560]) {
    test(`${width}px ${theme}: a peek on code and on a doc, inside the window`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 900, width });
      await open(page, "#files?file=docs%2Fbrew.md", theme);
      await page
        .locator(".prose .s-chip[data-is=code]", { hasText: "#steep" })
        .click();
      await page.waitForTimeout(400);
      expect(await overflow(page)).toEqual([]);
      await expect(card(page)).toHaveScreenshot(
        `peek-code-${width}-${theme}.png`
      );
      await page.keyboard.press("Escape");
      await page.locator(".prose .s-wiki").first().click();
      await page.waitForTimeout(400);
      expect(await overflow(page)).toEqual([]);
      await expect(card(page)).toHaveScreenshot(
        `peek-doc-${width}-${theme}.png`
      );
    });
  }
}
