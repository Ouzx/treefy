import { expect, test } from "@playwright/test";

import { open, overflow } from "./open";

const views = {
  overview: "#overview",
  review: "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md&node=0.2",
  wizard: "#wizard?entry=branch%3Awt%2Fsteep-alarm&step=1",
  files: "#files?entry=branch%3Awt%2Fbig&file=src%2Fbrew.ts",
  prs: "#prs",
  diff: "#diff?entry=branch%3Awt%2Fsteep-alarm",
};
const widths = [390, 768, 1024, 1440];

for (const theme of ["light", "dark"] as const) {
  for (const width of widths) {
    test.describe(`${width}px, ${theme}`, () => {
      test.use({ viewport: { width, height: width < 900 ? 844 : 900 } });

      for (const [name, hash] of Object.entries(views)) {
        test(`${name}: nothing past the window's edge, and as it looked`, async ({
          page,
        }) => {
          await open(page, hash, theme);
          expect(await overflow(page)).toEqual([]);
          await expect(page).toHaveScreenshot(`${name}-${width}-${theme}.png`);
        });
      }

      test("Help's shortcuts fit their dialog", async ({ page }) => {
        await open(page, views.review, theme);
        await page.keyboard.press("F1");
        // The number row picks a tab once the dialog is there: pressed sooner, it's lost and the shot is the Legend's
        await expect(page.locator(".modal .dtabs")).toBeVisible();
        await page.keyboard.press("Digit2");
        await expect(
          page.locator(".modal .dtabs [aria-selected=true]")
        ).toHaveText(/Shortcuts/);
        const fits = await page.evaluate(() => {
          const mb = document.querySelector(".modal .mb")!;
          return mb.scrollWidth <= mb.clientWidth + 1;
        });
        expect(fits).toBe(true);
        await expect(page).toHaveScreenshot(`help-${width}-${theme}.png`);
      });
    });
  }
}

test.describe("what opens on top stays inside the window, and the keys that open it", () => {
  test.use({ viewport: { width: 1440, height: 640 } });

  for (const [name, hash] of [
    ["Review", views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm")],
    ["the Wizard", views.wizard.replace("step=1", "step=0")],
  ] as const) {
    test(`${name}: your agent's call opened near the window's foot is inside it at once, before any scroll`, async ({
      page,
    }) => {
      await open(page, hash);
      const mark = page.locator(".lcall > .call").first();
      await mark.waitFor();
      // As near the foot as its pane lets it go
      await mark.evaluate((el) => {
        let p = el.parentElement;
        while (p && !/auto|scroll/.test(getComputedStyle(p).overflowY)) {
          p = p.parentElement;
        }
        p!.scrollTop += el.getBoundingClientRect().top - (innerHeight - 40);
      });
      await page.waitForTimeout(200);
      await mark.click();
      await page.waitForTimeout(120);
      const r = await page.evaluate(() => {
        const b = document
          .querySelector(".cpop:popover-open")!
          .getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, h: innerHeight };
      });
      expect(r.top).toBeGreaterThanOrEqual(0);
      expect(r.bottom).toBeLessThanOrEqual(r.h);
    });
  }

  test("three backticks within 400 ms open the box at projects:, two at prs:", async ({
    page,
  }) => {
    await open(page, "#overview");
    for (const key of ["Backquote", "Backquote", "Backquote"]) {
      await page.keyboard.press(key);
    }
    await expect(page.locator(".palette input")).toHaveValue("projects: ");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    await page.keyboard.press("Backquote");
    await page.keyboard.press("Backquote");
    await expect(page.locator(".palette input")).toHaveValue("prs: ");
  });
});

test.describe("a long file read whole", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a card picked opens at its first change, under its header, not at the file's first line", async ({
    page,
  }) => {
    await open(page, `#diff?entry=commit%3A${process.env.TREEFY_E2E_LONG}`);
    await page.keyboard.press("s");
    await page.waitForTimeout(800);
    const at = await page.evaluate(() => {
      const card = document.querySelector(".chg.sel");
      const head = card?.querySelector(".ch")?.getBoundingClientRect();
      const change = card?.querySelector(".hpart")?.getBoundingClientRect();
      return { change: change?.top, head: head?.bottom, h: innerHeight };
    });
    expect(at.change).toBeGreaterThanOrEqual(at.head!);
    expect(at.change).toBeLessThan(at.h / 2);
  });

  test("a change picked that isn't its card's first opens at that change, under the card's header, its file read late", async ({
    page,
  }) => {
    // As one file among many is read: the lines between its changes are drawn after the card lands
    await page.route(/\/api\/file/, async (r) => {
      await new Promise((done) => setTimeout(done, 1500));
      await r.continue();
    });
    await open(
      page,
      `#diff?entry=commit%3A${process.env.TREEFY_E2E_TWO}&file=src%2Fsteps.ts&hunk=1`
    );
    await page.locator(".chg.sel:not([data-reading])").waitFor();
    await page.waitForTimeout(800);
    const at = await page.evaluate(() => {
      const card = document.querySelector(".chg.sel");
      const head = card?.querySelector(".ch")?.getBoundingClientRect();
      const change = [...(card?.querySelectorAll<HTMLElement>(".hpart") ?? [])]
        .find((p) => p.dataset.hunk === "src/steps.ts\u00001")
        ?.getBoundingClientRect();
      return { change: change?.top, head: head?.bottom, h: innerHeight };
    });
    expect(at.change).toBeGreaterThanOrEqual(at.head!);
    expect(at.change).toBeLessThan(at.h / 2);
  });
});

test.describe("a long card's minimap", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("takes the theme's colors as L switches it, not only when first drawn", async ({
    page,
  }) => {
    await open(
      page,
      "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md&node=0.2&file=src%2Fmeta%2Fsnapshot.json&hunk=0"
    );
    const strip = page.locator(".chgpane .chg.sel .minimap.on canvas");
    await strip.waitFor();
    // Its middle, the added lines' green
    const drawn = () =>
      strip.evaluate((c: HTMLCanvasElement) =>
        [
          ...c.getContext("2d")!.getImageData(1, Math.floor(c.height / 2), 1, 1)
            .data,
        ].join(",")
      );
    const dark = await drawn();
    await page.keyboard.press("KeyL");
    await page.waitForTimeout(300);
    expect(await drawn()).not.toBe(dark);
  });
});

test.describe("Diff, its keys and its reads", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("W and S in its files' list walk the list alone, not the cards too", async ({
    page,
  }) => {
    await open(page, views.diff);
    const rows = page.locator(".filespane .xtree [data-path]");
    await rows.first().focus();
    const at = await page.evaluate(() => location.hash);
    await page.keyboard.press("KeyS");
    await page.waitForTimeout(200);
    await expect(rows.nth(1)).toBeFocused();
    expect(await page.evaluate(() => location.hash)).toBe(at);
  });

  test("opened again, it reads none of its files again: each is read once for the change shown", async ({
    page,
  }) => {
    await open(page, views.diff);
    await page.keyboard.press("Digit1");
    await page.locator(".hero").waitFor();
    await page.waitForTimeout(500);
    const reads: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/file?")) {
        reads.push(r.url());
      }
    });
    await page.keyboard.press("Alt+ArrowLeft");
    await page.locator(".chgpane .chg").first().waitFor();
    await page.waitForTimeout(800);
    expect(reads).toEqual([]);
  });
});

test.describe("matches lit as VS Code lights them", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the find lights every match in the code on screen, the one gone to stronger; a selection lights its other places", async ({
    page,
  }) => {
    await open(page, views.diff);
    await page.keyboard.press("Control+KeyF");
    await page.keyboard.type("tea");
    await page.waitForTimeout(400);
    const size = (name: string) =>
      page.evaluate((n) => CSS.highlights.get(n)?.size ?? 0, name);
    expect(await size("fd-all")).toBeGreaterThan(1);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    expect(await size("fd-hit")).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect.poll(() => size("fd-all")).toBe(0);
    await page.locator(".chgpane .cl .src").first().selectText();
    await page.evaluate(() => {
      const s = getSelection()!;
      const n = s.anchorNode!;
      s.setBaseAndExtent(n, 0, n, Math.min(3, n.textContent!.length));
    });
    await expect.poll(() => size("sel-all")).toBeGreaterThan(0);
  });
});
