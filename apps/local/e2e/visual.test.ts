import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { saveTaskLine } from "../shared/notes";
import { arrange } from "../shared/tasks";
import { open, overflow } from "./open";
import { test } from "./test";

const views = {
  overview: "#overview",
  review: "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md&node=0.2",
  wizard: "#wizard?entry=branch%3Awt%2Fsteep-alarm&step=1",
  files: "#files?entry=branch%3Awt%2Fbig&file=src%2Fbrew.ts",
  prs: "#prs",
  diff: "#diff?entry=branch%3Awt%2Fsteep-alarm",
  docs: "#docs?doc=docs%2Fbrew.md",
  pr: "#review?entry=branch%3Awt%2Fsteep-alarm&mode=pr",
};
const widths = [390, 768, 1024, 1440];
/** The 7,000-line card. */
const LONG_CARD =
  "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md&node=0.2&file=src%2Fmeta%2Fsnapshot.json&hunk=0";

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
        // It opens in its search, where → turns the tabs while it's empty
        await expect(
          page.getByRole("searchbox", { name: "Search the help" })
        ).toBeFocused();
        await page.keyboard.press("ArrowRight");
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

      test("Settings: its groups' titles plain to see", async ({ page }) => {
        await open(page, views.overview, theme);
        await page.keyboard.press("KeyP");
        await expect(page.locator(".modal.settings h4").first()).toBeVisible();
        await page.waitForTimeout(300);
        await expect(page).toHaveScreenshot(`settings-${width}-${theme}.png`);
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

  test("opened with no card picked, the first card lands at its first change, not its file's first line; a press after it moves nothing (round 13)", async ({
    page,
  }) => {
    // Its file read late, as one among many is: it lands once the lines above its change are drawn
    await page.route(/\/api\/file/, async (r) => {
      await new Promise((done) => setTimeout(done, 600));
      await r.continue();
    });
    await open(page, `#diff?entry=commit%3A${process.env.TREEFY_E2E_LONG}`);
    await page.locator(".chg[data-hunk]:not([data-reading])").first().waitFor();
    await page.waitForTimeout(400);
    const pane = page.locator(".diffpanes > .chgpane");
    const line = page.locator(".chg .cl", { hasText: "n * 2" });
    await expect(line).toBeInViewport();
    const top = await pane.evaluate((el) => el.scrollTop);
    expect(top).toBeGreaterThan(1000);
    const box = (await line.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(600);
    expect(await pane.evaluate((el) => el.scrollTop)).toBe(top);
    await expect(line).toBeInViewport();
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

test.describe("a small change near a long file's end on its minimap (round 12)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: its mark is drawn and in sight, read at the change, at the card's end, or from the card's top`, async ({
      page,
    }) => {
      await open(
        page,
        `#review?entry=commit%3A${process.env.TREEFY_E2E_END}&doc=%E2%88%85&file=src%2Fsteps.ts&hunk=0`,
        theme
      );
      const strip = page.locator(".chgpane .chg.sel .minimap.on canvas");
      await strip.waitFor();
      // Each row of the changes' lane drawn, and whether the strip is what the window shows there: not cut off by the card's end
      const rows = () =>
        strip.evaluate((c: HTMLCanvasElement) => {
          const d = c.getContext("2d")!.getImageData(1, 0, 1, c.height).data;
          const r = c.getBoundingClientRect();
          const k = r.height / c.height;
          const out: boolean[] = [];
          for (let y = 0; y < c.height; y++) {
            if (d[y * 4 + 3]! > 0) {
              out.push(
                document.elementFromPoint(r.left + 2, r.top + (y + 0.5) * k) ===
                  c
              );
            }
          }
          return out;
        });
      const seen = await rows();
      expect(seen.length).toBeGreaterThanOrEqual(2);
      expect(seen.every(Boolean)).toBe(true);
      await page.locator(".chgpane").evaluate((p) => (p.scrollTop = 0));
      await page.waitForTimeout(300);
      expect((await rows()).every(Boolean)).toBe(true);
    });
  }
});

test.describe("a long card's strip ends in one place (round 15)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /** How far over the window's foot the strip picked ends, in the page's own pixels, the app's size undone. */
  const foot = (page: Page) =>
    page.evaluate(() => {
      const c = document.querySelector(".chgpane .chg.sel .minimap.on canvas")!;
      const z = Number(getComputedStyle(document.documentElement).zoom) || 1;
      return (innerHeight - c.getBoundingClientRect().bottom) / z;
    });

  for (const size of [1, 1.2]) {
    test(`at ${size * 100}%: 88 px over the pane's foot, the card's top in sight or its header held, in zen and while it slides`, async ({
      page,
    }) => {
      // On the browser's own frames, which place the strip as the page scrolls
      await open(page, LONG_CARD, "dark", undefined, undefined, false);
      await page.evaluate((scale) => {
        const k = JSON.parse(localStorage.getItem("treefy:settings")!);
        localStorage.setItem(
          "treefy:settings",
          JSON.stringify({ ...k, scale })
        );
      }, size);
      await page.reload();
      await page.locator(".chgpane .chg.sel .minimap.on canvas").waitFor();
      // The card's top in sight under the node above it, its header held, and far down it
      for (const top of [200, 5000, 30_000]) {
        await page
          .locator(".chgpane")
          .evaluate((p, y) => (p.scrollTop = y), top);
        // Settled: as the page opens, the card still grows as its file is read and colored, and its strip is placed again
        await expect
          .poll(async () => Math.abs((await foot(page)) - 88), {
            message: `at ${top}`,
            timeout: 3000,
          })
          .toBeLessThan(1);
      }
      // Zen by its key, then back, and by auto zen on a scroll down: each frame of the slide, then settled. In v0.34.0 the foot went
      // 101 px down at each turn, 13 px past the window's. Each frame read as it is painted, after every frame callback and the
      // layout: by a resize observer on a speck resized each frame. One frame at most in which the page's own slide has no time yet,
      // or one further along than the time since it started, is the browser's, as it hands the slide's start from the compositor to
      // the page: there the page reads where its layout puts it, its motion not applied, and the strip's own can't be read in step
      const slide = async (go: () => Promise<void>, key: boolean) => {
        await page.evaluate((key) => {
          const w = window as unknown as { feet: number[] };
          w.feet = [];
          (w as unknown as { log: string[] }).log = [];
          const root = document.documentElement;
          const c = document.querySelector(
            ".chgpane .chg.sel .minimap.on canvas"
          )!;
          const z = Number(getComputedStyle(root).zoom) || 1;
          const read = () => {
            const end = performance.now() + 650;
            const speck = document.body.appendChild(
              document.createElement("i")
            );
            speck.style.cssText = "position:fixed;top:0;left:0;height:1px";
            const main = document.querySelector(".topbar + main")!;
            const t0 = performance.now();
            const seen = new ResizeObserver(() => {
              // Where the page's slide puts it now, and where the page is
              const slid = main.getAnimations()[0]?.effect;
              const [a = 0, b = 0] = (slid?.getKeyframes() ?? []).map(
                (k) => new DOMMatrix(String(k.transform)).m42
              );
              const p = slid ? slid.getComputedTiming().progress : 0;
              const at = new DOMMatrix(getComputedStyle(main).transform).m42;
              w.feet.push(
                typeof p === "number" && Math.abs(at - (a + (b - a) * p)) < 0.5
                  ? (innerHeight - c.getBoundingClientRect().bottom) / z
                  : Number.NaN
              );
              (w as unknown as { log: string[] }).log ??= [];
              (w as unknown as { log: string[] }).log.push(
                `${Math.round((innerHeight - c.getBoundingClientRect().bottom) / z)}/${Math.round(new DOMMatrix(getComputedStyle(main).transform).m42)}/${Math.round(Number(main.getAnimations()[0]?.currentTime ?? -1))}/${Math.round(performance.now() - t0)}/${c.getAnimations()[0]?.currentTime === null ? "n" : Math.round(Number(c.getAnimations()[0]?.currentTime ?? -1))}`
              );
            });
            seen.observe(speck);
            const f = () => {
              speck.style.width = speck.style.width === "1px" ? "2px" : "1px";
              if (performance.now() < end) {
                requestAnimationFrame(f);
              } else {
                seen.disconnect();
                speck.remove();
              }
            };
            requestAnimationFrame(f);
          };
          if (key) {
            root.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "z",
                code: "KeyZ",
                altKey: true,
                bubbles: true,
              })
            );
            read();
          } else {
            const turned = new MutationObserver(() => {
              turned.disconnect();
              read();
            });
            turned.observe(root, { attributeFilter: ["class"] });
          }
        }, key);
        await go();
        await page.waitForTimeout(700);
        const feet = await page.evaluate(
          () => (window as unknown as { feet: number[] }).feet
        );
        const log = await page.evaluate(
          () => (window as unknown as { log: string[] }).log
        );
        if (
          Math.max(
            ...feet.filter((x) => !Number.isNaN(x)).map((x) => Math.abs(x - 88))
          ) >= 2 ||
          feet.some(Number.isNaN)
        ) {
          console.log("BAD", key, log.join(" "));
        }
        const read = feet.filter((x) => !Number.isNaN(x));
        expect(read.length).toBeGreaterThan(5);
        expect(feet.length - read.length).toBeLessThan(2);
        expect(
          Math.max(...read.map((x) => Math.abs(x - 88))),
          feet.map((x) => Math.round(x)).join(" ")
        ).toBeLessThan(2);
        expect(Math.abs((await foot(page)) - 88)).toBeLessThan(1);
      };
      await slide(async () => {}, true);
      await slide(async () => {}, true);
      await page.mouse.move(700, 500);
      await slide(() => page.mouse.wheel(0, 300), false);
      expect(
        await page.evaluate(() =>
          document.documentElement.classList.contains("zen")
        )
      ).toBe(true);
      // From the card's top, the wheel going on through the slide: the card moves up under the strip meanwhile
      await page.locator(".chgpane").evaluate((p) => (p.scrollTop = 0));
      await page.waitForTimeout(700);
      await slide(async () => {
        for (let i = 0; i < 6; i++) {
          await page.mouse.wheel(0, 40);
          await page.waitForTimeout(40);
        }
      }, false);
      // At the card's end, it goes up with the end, its foot 4 px over it
      await page
        .locator(".chgpane")
        .evaluate((p) => (p.scrollTop = p.scrollHeight));
      await page.waitForTimeout(200);
      const end = await page.evaluate(() => {
        const card = document.querySelector(".chgpane .chg.sel")!;
        const z = Number(getComputedStyle(document.documentElement).zoom) || 1;
        return (
          (card.querySelector(".cbody")!.getBoundingClientRect().bottom -
            card.querySelector(".minimap canvas")!.getBoundingClientRect()
              .bottom) /
          z
        );
      });
      expect(Math.abs(end - 4)).toBeLessThan(1.5);
    });
  }
});

test.describe("the minimap On: every card's, a short one's too (round 15)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: as long as the card's body, its marks on it, the view's frame over all of it`, async ({
      page,
    }) => {
      await open(page, views.diff, theme);
      await page.evaluate(() => {
        const k = JSON.parse(localStorage.getItem("treefy:settings")!);
        localStorage.setItem(
          "treefy:settings",
          JSON.stringify({ ...k, minimap: "on" })
        );
      });
      await page.reload();
      await page.waitForTimeout(800);
      const cards = page.locator(".chgpane .chg[data-hunk]");
      const first = cards.first();
      await first.locator(".minimap.on canvas").waitFor();
      const at = await first.evaluate((card) => {
        const body = card.querySelector(".cbody")!.getBoundingClientRect();
        const c = card.querySelector<HTMLCanvasElement>(".minimap canvas")!;
        const r = c.getBoundingClientRect();
        const f = card.querySelector(".mmview")!.getBoundingClientRect();
        // The changes' lane: how many of its pixels are drawn
        const d = c.getContext("2d")!.getImageData(1, 0, 1, c.height).data;
        let drawn = 0;
        for (let i = 3; i < d.length; i += 4) {
          drawn += d[i]! > 0 ? 1 : 0;
        }
        return {
          top: r.top - body.top,
          foot: body.bottom - r.bottom,
          frame: [f.top - r.top, r.bottom - f.bottom],
          drawn,
          short: body.height < innerHeight,
        };
      });
      expect(at.short).toBe(true);
      expect(Math.abs(at.top)).toBeLessThan(1);
      expect(Math.abs(at.foot - 4)).toBeLessThan(1);
      expect(at.drawn).toBeGreaterThan(0);
      expect(Math.max(...at.frame.map(Math.abs))).toBeLessThan(2);
      await expect(first).toHaveScreenshot(`minimap-on-${theme}.png`);
      // Every card has one
      expect(await page.locator(".chgpane .chg .minimap.on").count()).toBe(
        await cards.count()
      );
    });
  }

  test("Off: none, a long card's neither", async ({ page }) => {
    await open(page, LONG_CARD);
    await page.locator(".chgpane .chg.sel .minimap.on").waitFor();
    await page.keyboard.press("KeyP");
    await page
      .locator(".modal.settings .srow", { hasText: "Minimap" })
      .getByRole("button", { name: "Off" })
      .click();
    await expect(page.locator(".chgpane .minimap")).toHaveCount(0);
  });
});

test.describe("Alt and the wheel, change to change (round 15)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /** The change picked, as the address names it: its file and its hunk's index. */
  const at = (page: Page) =>
    page.evaluate(() => {
      const q = new URLSearchParams(location.hash.split("?")[1]);
      return `${q.get("file")}\u0000${q.get("hunk")}`;
    });
  /** Alt held, the wheel turned: one notch, or a trackpad's stream of small steps, a frame apart. */
  const turn = async (page: Page, dy: number, steps = 1) => {
    await page.keyboard.down("Alt");
    for (let i = 0; i < steps; i++) {
      await page.mouse.wheel(0, dy);
      if (steps > 1) {
        await page.waitForTimeout(16);
      }
    }
    await page.keyboard.up("Alt");
    await page.waitForTimeout(700);
  };

  test("in Diff: a notch a change, across cards, landing under the card's header; a trackpad's stream one; the wheel alone scrolls", async ({
    page,
  }) => {
    await open(page, views.diff);
    await page.locator(".chg[data-hunk]:not([data-reading])").first().waitFor();
    await page.mouse.move(600, 500);
    // The changes in the order the cards draw them, across their files
    const order = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".chgpane .hpart")].map(
        (e) => e.dataset.hunk!
      )
    );
    const files = new Set(order.map((k) => k.split("\u0000")[0]));
    expect(files.size).toBeGreaterThan(1);
    const seen: string[] = [];
    for (let i = 0; i < Math.min(4, order.length - 1); i++) {
      await turn(page, 100);
      seen.push(await at(page));
      // Where the keys land a change: under its card's header, in the pane's upper half
      const lands = await page.evaluate((key) => {
        const part = [...document.querySelectorAll<HTMLElement>(".hpart")].find(
          (e) => e.dataset.hunk === key
        )!;
        const head = part.closest(".chg")!.querySelector(".ch")!;
        return {
          top: part.getBoundingClientRect().top,
          head: head.getBoundingClientRect().bottom,
          h: innerHeight,
        };
      }, seen.at(-1)!);
      expect(lands.top).toBeGreaterThanOrEqual(lands.head - 1);
      expect(lands.top).toBeLessThan(lands.h / 2);
    }
    expect(seen).toEqual(order.slice(1, seen.length + 1));
    // Back up, a notch
    await turn(page, -100);
    expect(await at(page)).toBe(order[seen.length - 1]);
    // A trackpad's stream: one change, not one a step
    await turn(page, -4, 20);
    expect(await at(page)).toBe(order[seen.length - 2]);
    // The wheel alone scrolls the pane, and picks nothing
    const was = await at(page);
    const top = await page.locator(".chgpane").evaluate((p) => p.scrollTop);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(500);
    expect(
      await page.locator(".chgpane").evaluate((p) => p.scrollTop)
    ).toBeGreaterThan(top);
    expect(await at(page)).toBe(was);
  });

  test("Alt and W or S do as Alt and the wheel, in Diff and among a step's changes in the Wizard", async ({
    page,
  }) => {
    await open(page, views.diff);
    await page.locator(".chg[data-hunk]:not([data-reading])").first().waitFor();
    const order = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".chgpane .hpart")].map(
        (e) => e.dataset.hunk!
      )
    );
    const press = async (key: string) => {
      await page.keyboard.press(key);
      await page.waitForTimeout(700);
    };
    await press("Alt+KeyS");
    expect(await at(page)).toBe(order[1]);
    await press("Alt+KeyS");
    expect(await at(page)).toBe(order[2]);
    await press("Alt+KeyW");
    expect(await at(page)).toBe(order[1]);

    await open(page, views.wizard);
    const cards = page.locator(".wmain .chg[data-hunk]");
    await cards.first().waitFor();
    const picked = page.locator(".wmain .chg.sel");
    await expect(picked).toHaveCount(0);
    await press("Alt+KeyS");
    await expect(picked).toHaveCount(1);
    // Never past the step's ends
    await press("Alt+KeyS");
    await expect(page.locator(".toast").last()).toContainText(
      "This step's last change"
    );
    await press("Alt+KeyW");
    await expect(page.locator(".toast").last()).toContainText(
      "This step's first change"
    );
  });

  test("in the Wizard, scrolled past a step's first change with none picked, Alt and S goes on from what's in view, not back to it", async ({
    page,
  }) => {
    await open(
      page,
      `#wizard?entry=commit%3A${process.env.TREEFY_E2E_MANY}&step=0`
    );
    const pane = page.locator(".wmain");
    await page.locator(".wmain .chg[data-hunk]").nth(3).waitFor();
    await pane.evaluate((p) => p.scrollTo({ top: 2500 }));
    await page.waitForTimeout(500);
    const was = await pane.evaluate((p) => p.scrollTop);
    expect(was).toBeGreaterThan(1000);
    await page.keyboard.press("Alt+KeyS");
    await page.waitForTimeout(900);
    expect(await pane.evaluate((p) => p.scrollTop)).toBeGreaterThan(was - 200);
    await expect(page.locator(".wmain .chg.sel")).toHaveCount(1);
  });

  test("in Review, a long file read whole: down to its next change and back, at once with less motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(
      page,
      `#review?entry=commit%3A${process.env.TREEFY_E2E_TWO}&doc=%E2%88%85&file=src%2Fsteps.ts&hunk=0`
    );
    await page.locator(".chg.sel:not([data-reading])").waitFor();
    await page.mouse.move(900, 500);
    const part = (i: number) =>
      page.evaluate((i) => {
        const p = [...document.querySelectorAll<HTMLElement>(".hpart")].find(
          (e) => e.dataset.hunk === `src/steps.ts\u0000${i}`
        )!;
        return p.getBoundingClientRect().top;
      }, i);
    await page.keyboard.down("Alt");
    await page.mouse.wheel(0, 100);
    await page.keyboard.up("Alt");
    // With less motion, it lands at once
    await page.waitForTimeout(100);
    expect(await at(page)).toBe("src/steps.ts\u00001");
    expect(await part(1)).toBeLessThan(450);
    expect(await part(1)).toBeGreaterThan(0);
    await turn(page, -100);
    expect(await at(page)).toBe("src/steps.ts\u00000");
    expect(await part(0)).toBeLessThan(450);
  });
});

test.describe("Diff's bar at a phone's width (round 15)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: a commit whose title is its whole SHA fits, the title cut short first`, async ({
      page,
    }) => {
      await open(
        page,
        `#diff?entry=commit%3A${process.env.TREEFY_E2E_TWO}`,
        theme
      );
      expect(await overflow(page)).toEqual([]);
      const title = page.locator(".dbar .dtitle .mono");
      await expect(title).toContainText(process.env.TREEFY_E2E_TWO!);
      expect(
        await title.evaluate((el) => el.scrollWidth > el.clientWidth)
      ).toBe(true);
      // Its SHA is new each run: hidden in the shot
      await expect(page).toHaveScreenshot(`diff-commit-390-${theme}.png`, {
        mask: [title],
      });
    });
  }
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

  test("a file's circle in its files' list checks all of its changes, as Review's tree checks a node, and unchecks them (round 12)", async ({
    page,
  }) => {
    await open(page, views.diff);
    let saved = 0;
    page.on("response", (r) => {
      if (r.url().includes("/api/marks?") && r.request().method() === "POST") {
        saved++;
      }
    });
    const row = page.locator(".filespane .xtree .xr.file").first();
    const circle = row.locator(".ck");
    const path = (await row.getAttribute("data-path"))!;
    // Its cards, each done or not
    const cards = () =>
      page.evaluate(
        (p) =>
          [...document.querySelectorAll<HTMLElement>(".chgpane .chg")]
            .filter((c) => c.dataset.hunk?.startsWith(`${p}\0`))
            .map((c) => c.classList.contains("done")),
        path
      );
    expect(await cards()).toContain(false);
    await expect(circle).toHaveAttribute("aria-pressed", "false");
    await circle.click();
    await expect(circle).toHaveAttribute("aria-pressed", "true");
    await expect(row).toHaveClass(/done/);
    await expect.poll(cards).not.toContain(false);
    // The press is the circle's: the file isn't picked for it
    expect(await page.evaluate(() => location.hash)).not.toContain("file=");
    await circle.click();
    await expect(circle).toHaveAttribute("aria-pressed", "false");
    await expect.poll(cards).not.toContain(true);
    // Both saved before the page goes, or the next check opens on the check still there
    await expect.poll(() => saved).toBe(2);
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

test.describe("side panels resize as Review's tree does: dragged, put back by a double click, kept (round 11)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const sides = [
    ["Diff's files", views.diff, ".diffpanes", ".filespane"],
    ["Review's files", views.review, ".panes4", ".filespane"],
    ["the PRs' side", views.prs, ".atlas-wrap", ".atlas-side"],
    ["the docs' side", "#docs", ".atlas-wrap", ".atlas-side"],
    ["a doc read", views.docs, ".atlas-wrap", ".atlas-side"],
    ["Files' outline and history", views.files, ".vmain", ".vside"],
  ] as const;
  for (const [name, hash, box, panel] of sides) {
    test(`${name}: a drag of its inner edge widens it, kept as the page opens again; a double click puts it back`, async ({
      page,
    }) => {
      await open(page, hash);
      if (box === ".panes4") {
        // The files' panel is off at first in Review
        await page.keyboard.press("KeyX");
      }
      const side = page.locator(`${box} > ${panel}`);
      // No room of its own: there, over the panel's border, though no box of its own shows
      const line = page.locator(`${box} > .sideline`);
      await side.waitFor();
      await line.waitFor({ state: "attached" });
      const width = async () => (await side.boundingBox())!.width;
      const w0 = await width();
      const at = async () => {
        const b = (await line.boundingBox())!;
        return { x: b.x, y: b.y + b.height / 2 };
      };
      const { x, y } = await at();
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 120, y, { steps: 6 });
      await page.mouse.up();
      await expect.poll(width).toBeGreaterThan(w0 + 110);
      const w1 = await width();
      await page.reload();
      await side.waitFor();
      await page.waitForTimeout(500);
      expect(Math.abs((await width()) - w1)).toBeLessThan(2);
      const back = await at();
      await page.mouse.dblclick(back.x, back.y);
      await expect
        .poll(async () => Math.abs((await width()) - w0))
        .toBeLessThan(2);
    });
  }

  test("the PRs' side, where W and S walk: Shift and ← move its line left, the side wider; Shift and → back", async ({
    page,
  }) => {
    await open(page, views.prs);
    const side = page.locator(".atlas-wrap > .atlas-side");
    const width = async () => (await side.boundingBox())!.width;
    const w0 = await width();
    await page.keyboard.press("Shift+ArrowLeft");
    await expect.poll(width).toBeCloseTo(w0 + 48, 0);
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(width).toBeCloseTo(w0, 0);
  });
});

test.describe("Review's header: the change and its progress, the rest a setting, keys or the box (round 11)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const steep = views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm");

  test("its title, its facts and its progress ring; no verdict, tabs, rounds, GitHub link or read-first row", async ({
    page,
  }) => {
    await open(page, steep);
    const head = page.locator(".rhead");
    await expect(head.locator(".l1")).toBeVisible();
    await expect(head.locator(".l2")).toBeVisible();
    await expect(head.locator(".progress .ring")).toBeVisible();
    for (const gone of [".verdict", ".seg", ".rounds", ".rfirst", "a[href]"]) {
      await expect(head.locator(gone), gone).toHaveCount(0);
    }
  });

  test("N goes to the first read-first change with the row hidden; the setting shows the row", async ({
    page,
  }) => {
    await open(page, steep);
    await page.keyboard.press("KeyN");
    await expect
      .poll(() => page.evaluate(() => location.hash))
      .toMatch(/file=src%2Ftimer\.ts/);
    await page.evaluate(() =>
      localStorage.setItem(
        "treefy:settings",
        JSON.stringify({ toured: true, theme: "dark", readFirst: true })
      )
    );
    await page.reload();
    await expect(page.locator(".rhead .rfirst")).toBeVisible();
  });

  test("the box's commands Flows, Map and Flags switch its tabs", async ({
    page,
  }) => {
    await open(page, steep);
    for (const [name, shows] of [
      ["Flags", ".flags"],
      ["Map", ".map"],
      ["Flows", ".panes4"],
    ] as const) {
      await page.keyboard.press("Control+Shift+KeyP");
      await page.keyboard.type(name);
      await expect(page.locator(".palette .pi.on .pl"), name).toHaveText(
        new RegExp(`^${name}`)
      );
      await page.keyboard.press("Enter");
      await expect(page.locator(shows).first(), name).toBeVisible();
    }
  });
});

test.describe("a selection's other matches on a long card's minimap (round 11)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("marked down the strip beside the changes, gone with the selection", async ({
    page,
  }) => {
    await open(
      page,
      "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md&node=0.2&file=src%2Fmeta%2Fsnapshot.json&hunk=0"
    );
    const strip = page.locator(".chgpane .chg.sel .minimap.on canvas");
    await strip.waitFor();
    // The lane beside the changes: how many of its pixels are drawn
    const lane = () =>
      strip.evaluate((c: HTMLCanvasElement) => {
        const d = c
          .getContext("2d")!
          .getImageData(Math.round(7 * (c.width / 14)), 0, 1, c.height).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) {
          n += d[i]! > 0 ? 1 : 0;
        }
        return n;
      });
    expect(await lane()).toBe(0);
    // "schema", in every record of the file
    await page.evaluate(() => {
      const src = [...document.querySelectorAll(".chg.sel .cl .src")].find(
        (e) => e.textContent!.includes("schema")
      )!;
      const walk = document.createTreeWalker(src, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        const i = t.textContent!.indexOf("schema");
        if (i !== -1) {
          getSelection()!.setBaseAndExtent(t, i, t, i + 6);
          return;
        }
      }
    });
    await expect.poll(lane).toBeGreaterThan(100);
    await page.evaluate(() => getSelection()!.removeAllRanges());
    await expect.poll(lane).toBe(0);
  });
});

test.describe("Review's PR view: the PR's own description, then treefy's part (round 12)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const steep = views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm");

  test("Q and E and the box reach it; a branch with no PR says so, and still shows its flows, flags and files, each file opening in Diff", async ({
    page,
  }) => {
    await open(page, steep);
    // After Flows, Map and Flags
    for (const shows of [".map", ".flags", ".prview"]) {
      await page.keyboard.press("KeyE");
      await expect(page.locator(shows)).toBeVisible();
    }
    const view = page.locator(".prview");
    await expect(view.locator(".prd")).toContainText("no PR yet");
    for (const h of ["Flow", "Flags", "Changed files"]) {
      await expect(view.locator(".prbody h2", { hasText: h })).toBeVisible();
    }
    await page.keyboard.press("KeyQ");
    await expect(page.locator(".flags")).toBeVisible();
    await page.keyboard.press("Control+Shift+KeyP");
    await page.keyboard.type("PR:");
    await expect(page.locator(".palette .pi.on .pl")).toHaveText(/^PR: /);
    await page.keyboard.press("Enter");
    await expect(view).toBeVisible();
    const file = view.locator(".prb-files button").first();
    const path = (await file.getAttribute("data-file"))!;
    await file.click();
    await expect
      .poll(() => page.evaluate(() => decodeURIComponent(location.hash)))
      .toMatch(new RegExp(`^#diff\\?.*file=${path.replaceAll(".", "\\.")}`));
  });

  test("with a PR: a row atop the left column names it and opens the view; its description as Markdown, its trees drawn as trees", async ({
    page,
  }) => {
    // GitHub's answers, as gh would give them: the branch's PR, and its description
    await fakePrs(page, {
      "wt/steep-alarm": {
        number: 12,
        state: "open",
        title: "A reminder a minute before",
      },
    });
    await page.route(/\/api\/pr\?/, (route) =>
      route.fulfill({
        json: {
          body: "## Why\n\nA reminder **a minute** before the tea is ready.\n\n```tree\nBrewing\n└── a minute before → src/timer.ts#SOON\n```\n",
        },
      })
    );
    await open(page, steep);
    const row = page.locator(".rootpane .prrow");
    await expect(row).toContainText("#12");
    await row.click();
    const view = page.locator(".prview");
    await expect(view.locator(".prd h2", { hasText: "Why" })).toBeVisible();
    await expect(view.locator(".prd strong")).toHaveText("a minute");
    await expect(view.locator(".prd .treecard .ftree")).toBeVisible();
    await expect(
      view.locator(".prbody h2", { hasText: "Flags" })
    ).toBeVisible();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: a description treefy wrote shows its author's words alone, GitHub's small set of HTML drawn, the rest as text; its answers beside the flags (round 13)`, async ({
      page,
    }) => {
      await fakePrs(page, {
        "wt/steep-alarm": {
          number: 12,
          state: "open",
          title: "A reminder a minute before",
        },
      });
      await page.route(/\/api\/pr\?/, (route) =>
        route.fulfill({ json: { body: TREEFY_BODY } })
      );
      await open(page, views.pr, theme);
      const prd = page.locator(".prview .prd");
      await expect(prd).toContainText("Steeping now rings a minute early");
      await expect(prd).toContainText("Made with a tea timer.");
      // treefy's own sections and the tree of links under Changed files are its part's, drawn below from the review
      await expect(prd.locator("h2, pre")).toHaveCount(0);
      for (const gone of ["Flow", "Flags", "Changed files", "a debug log"]) {
        await expect(prd).not.toContainText(gone);
      }
      // A script or a tag outside the set shows as text, and never runs
      await expect(prd.locator("script, div[onclick], img")).toHaveCount(0);
      await expect(prd).toContainText(
        '<script>document.title = "ran"</script>'
      );
      expect(await page.title()).not.toBe("ran");
      await prd.locator("details summary").click();
      await expect(prd.locator("details b")).toHaveText("a minute");
      const link = prd.locator(
        'details a[href="https://example.com/tea-notes"]'
      );
      await expect(link).toHaveAttribute("rel", "noreferrer noopener");
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(
        prd.locator('details a[href="https://example.com/cup.png"]')
      ).toHaveText("a full cup");
      // The description's answer beside its flag, so the part passes treefy check
      await expect(page.locator(".prview .prb-flags li").first()).toContainText(
        "→ a debug log, gone before merge"
      );
      await expect(page.locator(".prview .prt .ph")).toContainText(
        "passes treefy check"
      );
      await page.waitForTimeout(400);
      await expect(page).toHaveScreenshot(`pr-body-1440-${theme}.png`);
    });
  }
});

test.describe("Diff with a PR: its bar's buttons icons alone, its PR a press away, its message over the cards (round 17)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const WHY =
    "## Why\n\nA reminder **a minute** before the tea is ready.\n\n```tree\nBrewing\n└── a minute before → src/timer.ts#SOON\n```\n\n```diff\n Ringing\n-├── a bell\n+├── a sand timer\n └── the cup is ready\n```\n";
  const withPr = async (page: Page) => {
    await fakePrs(page, {
      "wt/steep-alarm": {
        number: 12,
        state: "open",
        title: "A reminder a minute before",
      },
    });
    await page.route(/\/api\/pr\?/, (route) =>
      route.fulfill({ json: { body: WHY } })
    );
  };

  test("Approve, Request changes and Check all are icons alone, each named; a button opens the PR in a new tab", async ({
    page,
  }) => {
    await withPr(page);
    await open(page, views.diff);
    const bar = page.locator(".dbar");
    for (const name of ["Approve", "Request changes", "Check all"]) {
      const b = bar.getByRole("button", { name, exact: true });
      await expect(b).toBeVisible();
      await expect(b).toHaveText("");
    }
    await page.evaluate(() => {
      window.open = (url) => {
        document.body.dataset.opened = String(url);
        return null;
      };
    });
    await bar.getByRole("button", { name: "Open its PR in a new tab" }).click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-opened",
      "https://example.com/12"
    );
  });

  test("its PR's message over the cards, as Markdown, its trees drawn, the pane at its top; folded, it stays folded", async ({
    page,
  }) => {
    await withPr(page);
    await open(page, views.diff);
    const msg = page.locator(".chgpane .dmsg");
    await expect(msg).toContainText("#12");
    await expect(msg.locator("h2", { hasText: "Why" })).toBeVisible();
    await expect(msg.locator("strong")).toHaveText("a minute");
    await expect(msg.locator(".treecard .ftree").first()).toBeVisible();
    expect(
      await page.locator(".diffpanes > .chgpane").evaluate((p) => p.scrollTop)
    ).toBe(0);
    // A diff tree's lines are what the PR adds and removes, never their signs as text (round 19)
    await expect(msg.locator(".treecard .gl.add")).toContainText(
      "a sand timer"
    );
    await expect(msg.locator(".treecard .gl.del")).toContainText("a bell");
    await msg.locator("summary").click();
    await expect(msg.locator("h2")).toBeHidden();
    await open(page, views.diff);
    await expect(page.locator(".chgpane .dmsg")).toBeVisible();
    await expect(page.locator(".chgpane .dmsg h2")).toBeHidden();
  });

  test("a branch with no PR has no message and no PR button", async ({
    page,
  }) => {
    await open(page, views.diff);
    await expect(page.locator(".chgpane .dmsg")).toHaveCount(0);
    await expect(
      page.locator(".dbar").getByRole("button", {
        name: "Open its PR in a new tab",
      })
    ).toHaveCount(0);
  });

  test("the PR view is left by the mouse's back button or the close button in its header, each to the view before it", async ({
    page,
  }) => {
    await withPr(page);
    await open(page, views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm"));
    await page.keyboard.press("KeyE");
    await expect(page.locator(".map")).toBeVisible();
    const toPr = async () => {
      await page.keyboard.press("Control+Shift+KeyP");
      await page.keyboard.type("PR:");
      await expect(page.locator(".palette .pi.on .pl")).toHaveText(/^PR: /);
      await page.keyboard.press("Enter");
      await expect(page.locator(".prview")).toBeVisible();
    };
    await toPr();
    // A real side button through Chrome's input, as a mouse sends it: its release goes back a step
    const cdp = await page.context().newCDPSession(page);
    for (const type of ["mousePressed", "mouseReleased"] as const) {
      await cdp.send("Input.dispatchMouseEvent", {
        type,
        x: 700,
        y: 500,
        button: "back",
        clickCount: 1,
      });
    }
    await expect(page.locator(".prview")).toHaveCount(0);
    await expect(page.locator(".map")).toBeVisible();
    await toPr();
    // No other way out on the page: the close button sits in the description's header
    await expect(
      page.getByRole("button", { name: "Back to the flows" })
    ).toHaveCount(0);
    const close = page
      .locator(".prview .prd-head")
      .getByRole("button", { name: "Close the PR view" });
    await expect(close).toBeVisible();
    await expect(close).toHaveText("");
    await close.click();
    await expect(page.locator(".prview")).toHaveCount(0);
    await expect(page.locator(".map")).toBeVisible();
    // Opened from the flows, it closes to them
    await page.keyboard.press("KeyQ");
    await expect(page.locator(".flowpane")).toBeVisible();
    await toPr();
    await close.click();
    await expect(page.locator(".flowpane")).toBeVisible();
  });

  test("Shift and P shows or hides the PR's description: Diff's message card folds; Review's PR view opens, and closes to the view before", async ({
    page,
  }) => {
    await withPr(page);
    await open(page, views.diff);
    const why = page.locator(".dmsg h2");
    await expect(why).toBeVisible();
    await page.keyboard.press("Shift+KeyP");
    await expect(why).toBeHidden();
    await page.keyboard.press("Shift+KeyP");
    await expect(why).toBeVisible();
    await open(page, views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm"));
    await page.keyboard.press("KeyE");
    await expect(page.locator(".map")).toBeVisible();
    await page.keyboard.press("Shift+KeyP");
    await expect(page.locator(".prview")).toBeVisible();
    await page.keyboard.press("Shift+KeyP");
    await expect(page.locator(".prview")).toHaveCount(0);
    await expect(page.locator(".map")).toBeVisible();
  });

  test("a card shows the lines around its changes by default; Alt and V switches the whole file in and out, and says so", async ({
    page,
  }) => {
    await open(
      page,
      views.diff.replace("steep-alarm", "big"),
      "dark",
      undefined,
      undefined,
      true,
      {}
    );
    const more = page.locator(".chgpane .cmore");
    await expect(more.first()).toBeVisible();
    await page.keyboard.press("Alt+KeyV");
    await expect(page.locator(".toast").last()).toContainText("Whole file");
    await expect(more).toHaveCount(0);
    await page.keyboard.press("Alt+KeyV");
    await expect(page.locator(".toast").last()).toContainText(
      "Around the changes"
    );
    await expect(more.first()).toBeVisible();
  });

  test("Alt and Shift with S or W opens more of the file, and the change read stays where it was, other files' cards under it", async ({
    page,
  }) => {
    await open(
      page,
      `#diff?entry=commit%3A${process.env.TREEFY_E2E_MANY}&file=src%2Fcups%2Fcup1.ts&hunk=0`,
      "dark",
      undefined,
      undefined,
      false,
      {}
    );
    const card = page.locator(".chg.sel");
    const change = card.locator(".hpart");
    const top = async () => Math.round((await change.boundingBox())!.y);
    // Once the page has glided to it, later on a busy machine
    await expect
      .poll(async () => {
        const y = await top();
        await page.waitForTimeout(300);
        return (await top()) - y;
      })
      .toBe(0);
    const was = await top();
    for (const [key, row] of [
      ["Alt+Shift+KeyS", ".cmore.down"],
      ["Alt+Shift+KeyW", ".cmore.up"],
    ] as const) {
      await page.keyboard.press(key);
      await expect(card.locator(row)).toHaveCount(0);
      await expect(card.locator(".cl.xtra").first()).toBeAttached();
      await page.waitForTimeout(300);
      expect(await top()).toBe(was);
    }
  });

  test("Review's PR view: a tree with a long line stays in its card, each card as wide as the column", async ({
    page,
  }) => {
    const long = `└── ${"the leaves steep for as long as their tea asks, ".repeat(8)}`;
    await page.route(/\/api\/pr\?/, (r) =>
      r.fulfill({
        json: {
          body: `A tree:\n\n\`\`\`tree Steeping\nTea\n${long}\n\`\`\`\n`,
        },
      })
    );
    await fakePrs(page, {
      "wt/steep-alarm": {
        number: 12,
        state: "open",
        title: "A reminder a minute before",
      },
    });
    await page.setViewportSize({ width: 1700, height: 900 });
    await open(page, views.pr);
    await expect(page.locator(".prview .treecard")).not.toHaveCount(0);
    const wide = await page.evaluate(() => {
      const w = (el: Element) => Math.round(el.getBoundingClientRect().width);
      return {
        column: w(document.querySelector(".prview-in")!),
        cards: [...document.querySelectorAll(".prview-in > .card")].map(w),
      };
    });
    expect(new Set(wide.cards)).toEqual(new Set([wide.column]));
  });

  test("Diff's PR message draws a table as wide as its card", async ({
    page,
  }) => {
    await withPr(page);
    await page.unroute(/\/api\/pr\?/);
    await page.route(/\/api\/pr\?/, (route) =>
      route.fulfill({
        json: { body: "| # | Fix |\n| --- | --- |\n| 1 | trim the name |\n" },
      })
    );
    await open(page, views.diff);
    const card = page.locator(".dmsg");
    const table = card.locator("table");
    await expect(table).toBeVisible();
    const [c, t] = await Promise.all([card.boundingBox(), table.boundingBox()]);
    // The card's border and its body's padding on each side, and nothing more, whatever the prose's measure
    expect(Math.round(t!.width)).toBe(Math.round(c!.width) - 2 - 32);
  });

  test("Review's PR view shows the review message its agent saved in place of the PR's, and says so; with none, the PR's", async ({
    page,
  }) => {
    await withPr(page);
    await page.route(/\/api\/message\?/, (route) =>
      route.fulfill({
        json: {
          entry: "branch:wt/steep-alarm",
          text: "Read **the alarm** first: the rest follows from it.",
          written: "2026-12-01T11:00:00Z",
        },
      })
    );
    await open(page, views.pr);
    const prd = page.locator(".prview .prd");
    await expect(prd.locator("strong")).toHaveText("the alarm");
    await expect(prd).not.toContainText("before the tea is ready");
    await expect(prd.locator(".prd-msg")).toHaveText("Review message");
    await page.unroute(/\/api\/message\?/);
    await open(page, views.pr);
    await expect(page.locator(".prview .prd")).toContainText(
      "before the tea is ready"
    );
    await expect(page.locator(".prview .prd .prd-msg")).toHaveCount(0);
  });
});

/** Pastes or drops a picture drawn here, `w` pixels wide, as the browser hands one over. */
const give = (page: Page, how: "paste" | "drop", w: number, type?: string) =>
  page.evaluate(
    async ([how, w, type]) => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [w, 120];
      const g = c.getContext("2d")!;
      g.fillStyle = "#c96";
      g.fillRect(0, 0, w, 120);
      const blob = await new Promise<Blob>((done) =>
        c.toBlob((b) => done(b!), "image/png")
      );
      const data = new DataTransfer();
      data.items.add(new File([type ? "x" : blob], "my cup.png", { type }));
      const init = { bubbles: true, cancelable: true };
      document
        .querySelector(how === "paste" ? ".dockc textarea" : ".pane, .wrap")!
        .dispatchEvent(
          how === "paste"
            ? new ClipboardEvent("paste", { ...init, clipboardData: data })
            : new DragEvent("drop", { ...init, dataTransfer: data })
        );
    },
    [how, w, type] as const
  );

test.describe("the review session: images in notes, and notes on what a PR says", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.afterEach(async ({ page }) => {
    const { origin, headers } = server();
    const at = `${origin}/api`;
    const list = await page.request.get(`${at}/sessions?project=tea-timer`, {
      headers,
    });
    for (const s of ((await list.json()) as { sessions: { id: string }[] })
      .sessions) {
      const r = await page.request.get(
        `${at}/notes?project=tea-timer&session=${s.id}`,
        { headers }
      );
      for (const n of (await r.json()) as { id: string }[]) {
        await page.request.delete(`${at}/notes?project=tea-timer&id=${n.id}`, {
          headers,
        });
      }
    }
  });

  test("an image pasted or dropped joins the note, kept over a reload; alone it's a note; large at a press, Esc back; deleted, undo brings it back; its path in the prompt copied", async ({
    page,
  }) => {
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, views.diff);
    await page.keyboard.press("t");
    const field = page.locator(".dockc textarea");
    const kept = page.locator(".dfield .nimg-open img");
    await give(page, "paste", 200);
    await expect(kept).toHaveCount(1);
    await give(page, "drop", 320);
    await expect(kept).toHaveCount(2);
    await expect(page.locator(".nimg.coming")).toHaveCount(0);
    // One that isn't an image is refused in words, the others kept
    await give(page, "paste", 1, "text/plain");
    await expect(page.locator(".toast").last()).toContainText(
      "not a PNG, JPEG, GIF or WebP image"
    );
    await page.locator(".dfield .nimg-x").first().click();
    await expect(kept).toHaveCount(1);
    await field.fill("The lid sits too low");
    // Unsent, its words and image are there after a reload
    await page.evaluate(() =>
      localStorage.setItem("treefy:session-open", "true")
    );
    await page.reload();
    await expect(field).toHaveValue("The lid sits too low");
    await expect(kept).toHaveJSProperty("naturalWidth", 320);
    await field.press("Enter");
    const note = page.locator(".dnote");
    await expect(note).toContainText("The lid sits too low");
    await expect(kept).toHaveCount(0);
    await note.locator(".nimg-open").click();
    const large = page.locator(".modal.nlarge img");
    await expect(large).toHaveJSProperty("naturalWidth", 320);
    await page.keyboard.press("Escape");
    await expect(large).toHaveCount(0);
    await expect(note).toBeVisible();
    // Back in the composer, its image with it
    await note.getByRole("button", { name: "Edit the note" }).click();
    await expect(kept).toHaveCount(1);
    await page.locator(".dedit button").click();
    await expect(kept).toHaveCount(0);
    // An image alone is a note
    await give(page, "paste", 240);
    await field.press("Enter");
    await expect(note).toHaveCount(2);
    await expect(note.nth(1).locator(".nimg-open img")).toHaveJSProperty(
      "naturalWidth",
      240
    );
    await note.nth(1).getByRole("button", { name: "Delete" }).click();
    await expect(note).toHaveCount(1);
    await page.locator(".dockh > svg").click();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("Control+z");
    await expect(note.nth(1).locator(".nimg-open img")).toHaveJSProperty(
      "naturalWidth",
      240
    );
    await page.getByRole("button", { name: "Copy the open notes" }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const paths = [...copied.matchAll(/Image to open: (.+)/g)].map(
      (m) => m[1]!
    );
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      expect(statSync(path).size).toBeGreaterThan(100);
      expect(path).toMatch(/\/\.git\/treefy\/images\/[a-z0-9]{24}\.png$/);
    }
  });

  const SAID =
    "## Why\n\nA reminder **a minute** before the tea is ready.\n\n```tree\nBrewing\n└── a minute before → src/timer.ts#SOON\n```\n";
  const say = async (page: Page) => {
    await fakePrs(page, {
      "wt/steep-alarm": { number: 12, state: "open", title: "A reminder" },
    });
    await page.route(/\/api\/pr\?/, (r) => r.fulfill({ json: { body: SAID } }));
  };
  /** Picks an element's words, as a drag over them does. */
  const pick = (page: Page, css: string) =>
    page.locator(css).evaluate((el) => {
      getSelection()!.selectAllChildren(el);
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
  const lit = (page: Page) =>
    page.evaluate(() =>
      [...(CSS.highlights.get("fd-hit") ?? [])].map(String).join("|")
    );

  test("words picked in Diff's PR message go in a note by F, and the note goes back to them, lit; with none picked, F notes the message whole", async ({
    page,
  }) => {
    await say(page);
    await open(page, views.diff);
    await pick(page, ".dmsg-body p");
    await expect(page.locator(".mpop")).toBeVisible();
    await page.keyboard.press("f");
    await page.keyboard.type("Say why a minute");
    await page.keyboard.press("Enter");
    await expect(page.locator(".notebox")).toHaveCount(0);
    await page.keyboard.press("t");
    await expect(page.locator(".dnote .dquote")).toContainText(
      "A reminder a minute before"
    );
    const back = page.locator(".dnote .dplaces button");
    await expect(back).toHaveText("Diff › #12 description");
    // Its card folded and another page open: the way back opens both
    await page.locator(".dmsg summary").click();
    await page.evaluate(() => (location.hash = "#overview"));
    await expect(page.locator(".dmsg")).toHaveCount(0);
    await back.click();
    await expect(page.locator(".dmsg-body p")).toBeVisible();
    await expect
      .poll(() => lit(page))
      .toBe("A reminder a minute before the tea is ready.");
    // With the window open, what's noted joins the note written there
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("f");
    await expect(page.locator(".dchip")).toHaveText("PR #12 · description");
  });

  test("Review's PR view: a review message noted, by its words or a node of its tree", async ({
    page,
  }) => {
    await say(page);
    await page.route(/\/api\/message\?/, (r) =>
      r.fulfill({
        json: {
          entry: "branch:wt/steep-alarm",
          text: SAID,
          written: "2026-12-01T11:00:00Z",
        },
      })
    );
    await open(page, views.pr);
    await expect(page.locator(".prd-msg")).toBeVisible();
    await page.keyboard.press("t");
    await expect(page.locator(".dockc textarea")).toBeFocused();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("f");
    const chip = page.locator(".dchip");
    await expect(chip).toHaveText("Review message · branch wt/steep-alarm");
    await page
      .locator(".prd-body [data-name^='a minute before']")
      .click({ button: "right" });
    await page
      .locator(".mmenu button", { hasText: "Add to the review session" })
      .click();
    await expect(chip.nth(1)).toHaveText(
      "Review message · branch wt/steep-alarm · a minute before"
    );
  });
});

/** A PR body treefy wrote, made up: the author's words, a details block, a script; then treefy's Flow, Flags and Changed files. */
const TREEFY_BODY = [
  "Steeping now rings a minute early, so the tea never sits past its time.",
  "",
  "<details>",
  "<summary>How it was tried</summary>",
  "",
  'Three cups of green, each rang <b>a minute</b> early: <a href="https://example.com/tea-notes">the tea notes</a>. <img src="https://example.com/cup.png" alt="a full cup">',
  "",
  "</details>",
  "",
  '<script>document.title = "ran"</script>',
  "",
  "## Flow",
  "",
  "### docs/brew.md: Brewing a cup (modified)",
  "",
  "```diff",
  " Brewing a cup",
  "+      a minute before, a reminder (src/timer.ts#SOON)",
  "```",
  "",
  "## Flags",
  "",
  "- src/log.ts: 1 hunk no node explains → a debug log, gone before merge",
  "",
  "## Changed files",
  "",
  "<pre>",
  "src/",
  '└── <a href="https://example.com/pull/12/files#diff-1">timer.ts</a> ... +12 −2',
  "</pre>",
  "",
  "Made with a tea timer.",
  "",
].join("\n");

/**
 * GitHub's PRs, as gh would give them: the branches here named in `by` as those PRs, and `extra`, PRs whose branches aren't here;
 * the repo's PR counts with them.
 */
async function fakePrs(
  page: Page,
  by: Record<string, { number: number; state: string; title: string }>,
  extra: object[] = []
) {
  // The project's own, not those of the repos inside it
  await page.route(/\/api\/prs\?(?!.*inside=1)/, async (route) => {
    const r = await route.fetch();
    // A copy the same as the page's is none at all
    if (r.status() !== 200) {
      return route.fulfill({ response: r });
    }
    const g = (await r.json()) as { source: string; prs: object[] };
    g.source = "github";
    g.prs = [
      ...g.prs.map((p) => {
        const as = by[(p as { head: string }).head];
        return as
          ? {
              ...p,
              ...as,
              id: `pr:${as.number}`,
              url: `https://example.com/${as.number}`,
            }
          : p;
      }),
      ...extra,
    ];
    await route.fulfill({ response: r, json: g });
  });
  await page.route(/\/api\/about\?/, async (route) => {
    const r = await route.fetch();
    if (r.status() !== 200) {
      return route.fulfill({ response: r });
    }
    await route.fulfill({
      response: r,
      json: { ...(await r.json()), prs: { open: 4, merged: 128, closed: 9 } },
    });
  });
}

/** Six PRs whose branches aren't here, made up: one with a long branch name and more lines, as a row's right side must hold. */
const AWAY = Array.from({ length: 6 }, (_, i) => ({
  id: `pr:${20 + i}`,
  number: 20 + i,
  state: "open",
  title: i ? `Cup size ${i}` : "Milk first, a setting",
  base: "main",
  head: i ? `wt/cup-${i}` : "wt/milk-first-setting-with-a-long-branch-name",
  author: "Kit Moss",
  created: "2026-11-30T10:00:00Z",
  updated: `2026-11-30T1${i}:00:00Z`,
  additions: i || 52,
  deletions: i ? 0 : 9,
  files: ["src/brew.ts"],
  mentions: [],
  url: `https://example.com/${20 + i}`,
}));

for (const width of widths) {
  test.describe(`Overview's band and rows, ${width}px (round 13)`, () => {
    test.use({ viewport: { width, height: width < 900 ? 2400 : 1600 } });

    test("each row's right side three lines, centred against its left, no pill touching or crossing the row's edge; 5 rows a section at first", async ({
      page,
    }) => {
      await fakePrs(
        page,
        {
          "wt/steep-alarm": {
            number: 12,
            state: "open",
            title: "A reminder a minute before the cup is ready",
          },
          "wt/big": { number: 13, state: "draft", title: "A big record" },
        },
        AWAY
      );
      await open(page, "#overview");
      await expect(page.locator(".ix-row .skel")).toHaveCount(0);
      const yours = page.locator(".ix-sec.yours");
      await expect(yours.locator(".ix-row")).toHaveCount(5);
      // Seven PRs at least, the page's own reads deciding where the draft sorts
      const all = Number(await yours.locator(".ix-count").textContent());
      expect(all).toBeGreaterThan(5);
      await expect(yours.locator(".pager-at")).toHaveText(`1–5 of ${all}`);
      await expect(page.locator(".band .ix-state")).toHaveText([
        "4",
        "128",
        "9",
      ]);
      const wrong = await page.evaluate((wide) => {
        const out: string[] = [];
        for (const row of document.querySelectorAll(".ix-row")) {
          const r = row.getBoundingClientRect();
          const name = row.querySelector(".ix-name")?.textContent;
          for (const pill of row.querySelectorAll<HTMLElement>(
            ".badge, .ptag, .btn, .chip"
          )) {
            const p = pill.getBoundingClientRect();
            if (
              p.top < r.top + 4 ||
              p.bottom > r.bottom - 4 ||
              p.left < r.left + 4 ||
              p.right > r.right - 4
            ) {
              out.push(`${pill.textContent} in ${name}`);
            }
          }
          const side = row.querySelector(".ix-side")!;
          const lines = [...side.children].filter(
            (x) => x.getBoundingClientRect().height
          );
          if (lines.length !== (row.querySelector(".ix-ref") ? 3 : 2)) {
            out.push(`${lines.length} lines on the right of ${name}`);
          }
          const s = side.getBoundingClientRect();
          if (wide && Math.abs(s.top + s.bottom - r.top - r.bottom) > 2) {
            out.push(`the right of ${name} off centre`);
          }
        }
        return out;
      }, width > 900);
      expect(wrong).toEqual([]);
      expect(await overflow(page)).toEqual([]);
    });

    test("a row's time sits right before its next action, on that line; a long title wraps to three lines at most, whole in its tooltip (round 14)", async ({
      page,
    }) => {
      await fakePrs(
        page,
        {
          "wt/steep-alarm": { number: 12, state: "open", title: LONG_TITLE },
          "wt/big": { number: 13, state: "open", title: "A big record" },
        },
        AWAY.slice(0, 2)
      );
      await open(page, "#overview");
      await expect(page.locator(".ix-row .skel")).toHaveCount(0);
      const wrong = await page.evaluate(() => {
        const out: string[] = [];
        for (const row of document.querySelectorAll(".ix-row")) {
          const name = row.querySelector(".ix-name")?.textContent;
          const when = row.querySelector(".ix-when")!.getBoundingClientRect();
          const go = row.querySelector(".ix-go")?.getBoundingClientRect();
          if (row.querySelector(".ix-nums .ix-when")) {
            out.push(`the time of ${name} beside its lines`);
          }
          if (
            go &&
            (when.right > go.left ||
              go.left - when.right > 16 ||
              Math.abs(when.top + when.bottom - go.top - go.bottom) > 2)
          ) {
            out.push(`the time of ${name} not right before its action`);
          }
        }
        return out;
      });
      expect(wrong).toEqual([]);
      // The long title: more than a line, three at most, cut; its tooltip whole once the pointer is on it. A short one, one line, none
      const long = page.locator(".ix-title", { hasText: /^A reminder/ });
      const short = page.locator(".ix-title", { hasText: "A big record" });
      // In lines, as tall as its number beside it
      const lines = (el: HTMLElement) =>
        Math.round(
          el.getBoundingClientRect().height /
            el.previousElementSibling!.getBoundingClientRect().height
        );
      expect(await long.evaluate(lines)).toBe(3);
      expect(await short.evaluate(lines)).toBe(1);
      await long.hover();
      await expect(long).toHaveAttribute("title", LONG_TITLE);
      await short.hover();
      await expect(short).not.toHaveAttribute("title");
      expect(await overflow(page)).toEqual([]);
    });

    test("each number's icon sits faint behind it in its cell's corner, cut at the cell's edge (round 14)", async ({
      page,
    }) => {
      await fakePrs(page, {});
      await open(page, "#overview");
      await expect(page.locator(".band .stat")).toHaveCount(8);
      await expect(page.locator(".band .skel")).toHaveCount(0);
      const wrong = await page.evaluate(() => {
        const out: string[] = [];
        for (const stat of document.querySelectorAll(".band .stat")) {
          const k = stat.querySelector(".k")!.textContent;
          const cell = stat.getBoundingClientRect();
          const clip = stat.querySelector(".stat-ico")!;
          const c = clip.getBoundingClientRect();
          const icon = clip.querySelector("svg")!.getBoundingClientRect();
          if (
            getComputedStyle(clip).overflow !== "hidden" ||
            Math.abs(c.left - cell.left) + Math.abs(c.right - cell.right) > 1 ||
            Math.abs(c.top - cell.top) + Math.abs(c.bottom - cell.bottom) > 1
          ) {
            out.push(`${k}: its icon isn't cut at its cell`);
          }
          if (icon.right <= cell.right && icon.bottom <= cell.bottom) {
            out.push(`${k}: its icon is all inside its cell`);
          }
          if (icon.left < cell.left + cell.width / 3 || icon.top < cell.top) {
            out.push(`${k}: its icon isn't in its corner`);
          }
          if (
            Number(getComputedStyle(clip.querySelector("svg")!).opacity) > 0.15
          ) {
            out.push(`${k}: its icon isn't faint`);
          }
        }
        return out;
      });
      expect(wrong).toEqual([]);
      expect(await overflow(page)).toEqual([]);
    });
  });
}

/** A PR title long enough to wrap past three lines at any width, made up. */
const LONG_TITLE =
  "A reminder a minute before the cup is ready, with a chime that grows a little louder each second until someone stops it, a second one for the milk, a third for the sugar, a setting for the quiet hours when none of them ring at all, so a late cup never wakes the house, and a short note in the log of every cup brewed that day, its leaves, its water and how long it steeped";

for (const theme of ["light", "dark"] as const) {
  for (const [width, zoom] of [
    [1440, 1],
    [1000, 1.2],
    [390, 1],
  ] as const) {
    test.describe(`Overview with PRs, ${Math.round(width * zoom)}px at ${zoom * 100}%, ${theme} (round 13)`, () => {
      test.use({
        viewport: { width, height: width < 900 ? 2400 : 1500 },
        deviceScaleFactor: zoom,
      });

      test("its band, its header and its rows, as they looked", async ({
        page,
      }) => {
        // As if you had opened none of them yet, whatever the tests before this one opened
        await page.route(/\/api\/marks\?/, (r) =>
          r.request().method() === "GET"
            ? r.fulfill({ json: {} })
            : r.fallback()
        );
        await fakePrs(
          page,
          {
            "wt/steep-alarm": {
              number: 12,
              state: "open",
              title: "A reminder a minute before the cup is ready",
            },
            "wt/big": { number: 13, state: "open", title: "A big record" },
          },
          AWAY.slice(0, 1)
        );
        await open(page, "#overview", theme);
        await expect(page.locator(".ix-row .skel")).toHaveCount(0);
        await expect(page.locator(".hero-top .hero-go")).toHaveText(
          /^Review #1[23] wt\/(steep-alarm|big)/
        );
        await expect(page.locator(".hero")).not.toContainText("root");
        await expect(page.locator(".hero")).not.toContainText("atlas");
        expect(await overflow(page)).toEqual([]);
        await page.waitForTimeout(400);
        await expect(page).toHaveScreenshot(
          `overview-prs-${Math.round(width * zoom)}-${zoom * 100}-${theme}.png`
        );
      });
    });
  }
}

test.describe("Diff's header, one slim bar (round 13)", () => {
  for (const width of [390, 1440]) {
    test.describe(`${width}px`, () => {
      test.use({ viewport: { width, height: width < 900 ? 844 : 900 } });

      test("the change and its size on the left, the SHAs in its tooltip; its progress, the verdict and the cards' tools on the right; no title row or subject", async ({
        page,
      }) => {
        await open(page, views.diff);
        const bar = page.locator(".dbar");
        await expect(bar.locator(".dtitle")).toHaveText("wt/steep-alarm");
        await expect(bar.locator(".dtitle")).toHaveAttribute(
          "title",
          /^[0-9a-f]{7} → [0-9a-f]{7}$/
        );
        await expect(bar.locator(".dfacts")).toHaveText(/^\+\d+ −\d+4 files$/);
        await expect(bar.locator(".progress .num")).toHaveText("0/4");
        for (const name of ["Approve", "Request changes"]) {
          await expect(bar.getByRole("button", { name })).toBeVisible();
        }
        await expect(bar.locator(".nfilt")).toBeVisible();
        await expect(bar).not.toContainText("feat:");
        for (const gone of [".rhead", ".phead", ".turn"]) {
          await expect(page.locator(`.review ${gone}`), gone).toHaveCount(0);
        }
        // One line, or two on a phone, and nothing past the window's edge
        const h = (await bar.boundingBox())!.height;
        expect(h).toBeLessThanOrEqual(width < 900 ? 84 : 45);
        expect(await overflow(page)).toEqual([]);
        if (width > 900) {
          // The files' panel: a slim title and one fold, its filter and its toggle the bar's
          const files = page.locator(".filespane");
          await expect(files.locator(".xbar .xtitle")).toHaveText("4 files");
          await expect(files.locator(".xbar button")).toHaveCount(1);
          await expect(
            files.getByRole("button", { name: "Fold all folders" })
          ).toBeVisible();
          await files.getByRole("button", { name: "Fold all folders" }).click();
          await expect(
            files.getByRole("button", { name: "Unfold all folders" })
          ).toBeVisible();
          await expect(files.locator(".xr.file")).toHaveCount(0);
          await files
            .getByRole("button", { name: "Unfold all folders" })
            .click();
          await expect(files.locator(".xr.file")).toHaveCount(4);
          await expect(files.locator(".nfilt")).toHaveCount(0);
          await expect(
            files.getByRole("button", { name: "Hide the files" })
          ).toHaveCount(0);
        }
      });
    });
  }

  test("Check all marks every change listed, then reads Uncheck all, which unmarks them again", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, views.diff);
    const bar = page.locator(".dbar");
    await bar.getByRole("button", { name: "Check all" }).click();
    await expect(bar.locator(".progress .num")).toHaveText("4/4");
    await bar.getByRole("button", { name: "Uncheck all" }).click();
    await expect(bar.locator(".progress .num")).toHaveText("0/4");
    await expect(bar.getByRole("button", { name: "Check all" })).toBeVisible();
  });
});

test.describe("Files with no hint row (round 13)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("no row over the code to hover a blue bar; a hovered line's nodes float over it, and the code never moves", async ({
    page,
  }) => {
    await open(page, views.files);
    await expect(page.locator(".viewer .covtip")).toHaveCount(0);
    await expect(page.locator(".viewer")).not.toContainText("Hover a line");
    const line = page.locator('.vbody .fl[data-line="8"]');
    const y = (await line.boundingBox())!.y;
    await line.hover();
    await expect(page.locator(".covfloat .chip")).toContainText(
      "Brewing a cup"
    );
    expect((await line.boundingBox())!.y).toBe(y);
    await page.mouse.move(150, 880);
    await expect(page.locator(".covfloat")).toHaveCount(0);
  });
});

test.describe("zen mode and auto zen (round 13)", () => {
  for (const width of [390, 1440]) {
    test.describe(`${width}px`, () => {
      const height = width < 900 ? 844 : 900;

      test.use({ viewport: { width, height } });

      const hidden = (page: Page) =>
        page.evaluate(
          () =>
            document.querySelector(".topbar")!.getBoundingClientRect().bottom <=
            0
        );
      const barTop = (page: Page) =>
        page
          .locator(".zhead")
          .evaluate((el) => Math.round(el.getBoundingClientRect().top));
      const wheel = async (page: Page, dy: number) => {
        const box = (await page
          .locator(".diffpanes > .chgpane")
          .boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, dy);
      };

      test("Alt and Z folds the top bar and the tabs away, the page taking their height; again, they're back", async ({
        page,
      }) => {
        await open(page, views.diff);
        expect(await barTop(page)).toBe(101);
        await page.keyboard.press("Alt+KeyZ");
        await expect.poll(() => hidden(page)).toBe(true);
        await expect.poll(() => barTop(page)).toBe(0);
        expect(
          await page
            .locator(".diffpanes")
            .evaluate((el) => Math.round(el.getBoundingClientRect().bottom))
        ).toBe(height);
        expect(await overflow(page)).toEqual([]);
        await page.keyboard.press("Alt+KeyZ");
        await expect.poll(() => barTop(page)).toBe(101);
        expect(await hidden(page)).toBe(false);
      });

      test("auto zen: a scroll down the cards folds the bars away, a small scroll up brings them back, as does the box's Zen mode", async ({
        page,
      }) => {
        await open(page, views.diff);
        await wheel(page, 300);
        await expect.poll(() => hidden(page)).toBe(true);
        await page.waitForTimeout(500);
        await wheel(page, -40);
        await expect.poll(() => hidden(page)).toBe(false);
        await page.waitForTimeout(500);
        await page.keyboard.press("Control+Shift+KeyP");
        await page.keyboard.type("Zen");
        await expect(page.locator(".palette .pi.on .pl")).toHaveText(
          /^Zen mode/
        );
        await page.keyboard.press("Enter");
        await expect.poll(() => hidden(page)).toBe(true);
      });

      test("with auto zen off, a scroll down keeps the bars; the key still folds them", async ({
        page,
      }) => {
        await open(page, views.diff);
        await page.evaluate(() =>
          localStorage.setItem(
            "treefy:settings",
            JSON.stringify({ toured: true, theme: "dark", autoZen: false })
          )
        );
        await page.reload();
        await page.locator(".dbar").waitFor();
        await wheel(page, 300);
        await page.waitForTimeout(600);
        expect(await hidden(page)).toBe(false);
        await page.keyboard.press("Alt+KeyZ");
        await expect.poll(() => hidden(page)).toBe(true);
      });
    });
  }

  test("1440px: the slide moves the cards with the bars frame by frame, never a gap at the window's foot; at the cards' foot their lines stay put; with less motion, at once", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // Each frame as the browser draws it: the bars' slide and a held pane's scroll in step
    await open(
      page,
      views.diff.replace("steep-alarm", "big"),
      "dark",
      undefined,
      undefined,
      false
    );
    // Each frame of a slide, from just before Alt and Z: the bars' foot, a line's top, the cards' foot and where they're scrolled
    const slide = () =>
      page.evaluate(
        () =>
          new Promise<
            { bar: number; line: number; foot: number; top: number }[]
          >((done) => {
            const pane = document.querySelector(".diffpanes > .chgpane")!;
            const r = pane.getBoundingClientRect();
            const line = document.elementFromPoint(
              r.left + 80,
              r.top + r.height / 2
            )!;
            const out: {
              bar: number;
              line: number;
              foot: number;
              top: number;
            }[] = [];
            const record = () =>
              out.push({
                bar: document.querySelector(".topbar")!.getBoundingClientRect()
                  .bottom,
                line: line.getBoundingClientRect().top,
                foot: pane.getBoundingClientRect().bottom,
                top: pane.scrollTop,
              });
            record();
            document.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "z",
                code: "KeyZ",
                altKey: true,
                bubbles: true,
              })
            );
            // Each frame after the slide's own work in it, as the browser draws it
            const t0 = performance.now();
            const step = () => {
              record();
              if (performance.now() - t0 < 500) {
                requestAnimationFrame(step);
              } else {
                done(out);
              }
            };
            requestAnimationFrame(step);
          })
      );
    const pane = page.locator(".diffpanes > .chgpane");
    await pane.evaluate((el) => (el.scrollTop = el.scrollHeight / 2));
    await page.waitForTimeout(900);
    for (const to of [0, 101]) {
      const frames = await slide();
      // Mid-slide frames, the bars partly away: the cards come with them, and the 12 px Diff's header is cut by, and fill the window
      // to its foot
      expect(frames.some((f) => f.bar > 5 && f.bar < 96)).toBe(true);
      for (const f of frames) {
        expect(
          Math.abs(f.line - f.bar - (frames[0]!.line - frames[0]!.bar))
        ).toBeLessThanOrEqual(12.5);
        expect(f.foot).toBeGreaterThanOrEqual(900);
        expect(f.top).toBe(frames[0]!.top);
      }
      expect(frames.at(-1)!.bar).toBe(to);
      await page.waitForTimeout(900);
    }
    // At their foot, the taller page would scroll them back: the bars fold away over lines that stay where they were
    await pane.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.waitForTimeout(900);
    const frames = await slide();
    for (const f of frames) {
      expect(Math.abs(f.line - frames[0]!.line)).toBeLessThanOrEqual(1.5);
      expect(f.foot).toBeGreaterThanOrEqual(900);
    }
    expect(frames.at(-1)!.bar).toBe(0);
    expect(
      await pane.evaluate(
        (el) => el.scrollHeight - el.clientHeight - el.scrollTop
      )
    ).toBeLessThanOrEqual(1);
    // With less motion asked for, they're back at once
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect((await slide())[1]!.bar).toBe(101);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`1440px, ${theme}: the bars shown, then folded away after a scroll down`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page, views.diff, theme);
      await expect(page).toHaveScreenshot(`zen-shown-${theme}.png`);
      const box = (await page.locator(".diffpanes > .chgpane").boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 300);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.querySelector(".topbar")!.getBoundingClientRect().bottom
          )
        )
        .toBeLessThanOrEqual(0);
      await page.waitForTimeout(400);
      await expect(page).toHaveScreenshot(`zen-hidden-${theme}.png`);
    });
  }
});

test.describe("slim headers in zen (ADR-135)", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  const PANE = ".chgpane, .wmain";
  /** Where the bars over what you read stand, from the window's top in the app's pixels; one out of sight left out. */
  const bars = (page: Page) =>
    page.evaluate(() => {
      const z = Number(document.documentElement.style.zoom || 1);
      const foot = (s: string) =>
        [...document.querySelectorAll(s)]
          .flatMap((el) => {
            const r = el.getBoundingClientRect();
            const top = document.elementFromPoint(
              r.left + r.width / 2,
              r.bottom - 3
            );
            return top && el.contains(top) ? [Math.round(r.bottom / z)] : [];
          })
          .sort((a, b) => a - b)[0] ?? 0;
      return {
        line: foot(".zline"),
        full: foot(".zfull"),
        pane: foot(".chgpane > .phead"),
        file: foot(".chg > .ch"),
      };
    });
  /** The first line of code in sight at the pane's middle, and where it stands. */
  const line = (page: Page) =>
    page.evaluate((s) => {
      const r = document.querySelector(s)!.getBoundingClientRect();
      const el = document
        .elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)!
        .closest(".cl")!;
      return [el.textContent, el.getBoundingClientRect().top];
    }, PANE);
  const down = async (page: Page) => {
    const box = (await page.locator(PANE).first().boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 700);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains("zen"))
      )
      .toBe(true);
    // Deep in a card, its bar held at the pane's top
    await page.locator(PANE).evaluate((el) => {
      const c = [...el.querySelectorAll<HTMLElement>(".chg")].at(-1)!;
      const by = c.getBoundingClientRect().top - el.getBoundingClientRect().top;
      el.scrollTop += Math.max(0, by + 300);
    });
    await page.waitForTimeout(900);
  };
  const state = (page: Page) =>
    page.evaluate(() => document.documentElement.dataset.zen);
  const long = (view: string) =>
    `${view}?entry=commit%3A${process.env.TREEFY_E2E_MANY}`;

  for (const [name, view, full] of [
    ["Review", "#review", { full: 69, pane: 125, file: 168 }],
    ["Diff", "#diff", { full: 45, pane: 0, file: 89 }],
  ] as const) {
    test(`${name}: one line and a file bar of 29 px; the pointer at the top brings the whole header back, no line of code moving`, async ({
      page,
    }) => {
      await open(page, long(view), "dark", undefined, undefined, false);
      await down(page);
      expect(await bars(page)).toEqual({
        line: 33,
        full: 0,
        pane: 0,
        file: 62,
      });
      const was = await line(page);
      await page.mouse.move(1200, 20);
      await page.waitForTimeout(500);
      expect(await state(page)).toBe("peek");
      expect(await bars(page)).toEqual({ line: 0, ...full });
      expect(await line(page)).toEqual(was);
      // Down to its last bar it stays; out of it, it slims again
      await page.mouse.move(1200, (full.pane || full.full) * 1.1 - 8);
      await page.waitForTimeout(400);
      expect(await state(page)).toBe("peek");
      await page.mouse.move(1200, 700);
      await expect.poll(() => state(page)).toBe("slim");
      await page.waitForTimeout(400);
      expect(await bars(page)).toEqual({
        line: 33,
        full: 0,
        pane: 0,
        file: 62,
      });
      expect(await line(page)).toEqual(was);
    });
  }

  test("the flow's own bar, in sight at its tree's top, opens nothing: a button under the pointer stays there", async ({
    page,
  }) => {
    await open(page, long("#review"), "dark", undefined, undefined, false);
    await down(page);
    const button = page.locator(".flowpane .phead button").last();
    const was = await button.boundingBox();
    await button.hover();
    await page.waitForTimeout(500);
    expect(await state(page)).toBe("slim");
    expect(await button.boundingBox()).toEqual(was);
  });

  test("the Wizard has no header over what you read: its file bar alone, 29 px", async ({
    page,
  }) => {
    await open(
      page,
      `${long("#wizard")}&step=0`,
      "dark",
      undefined,
      undefined,
      false
    );
    await down(page);
    expect((await bars(page)).file).toBe(29);
  });

  test("Tab into the header brings it back, out of it slims it; the commits' picker opened by its key shows its header", async ({
    page,
  }) => {
    await open(
      page,
      "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md",
      "dark",
      undefined,
      undefined,
      false
    );
    await down(page);
    const was = await line(page);
    await page
      .locator(".chgpane .phead button")
      .first()
      .evaluate((el) => {
        // As Tab moves it: a key pressed, then the focus
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
        (el as HTMLElement).focus();
      });
    await expect.poll(() => state(page)).toBe("peek");
    await page.waitForTimeout(400);
    expect(await line(page)).toEqual(was);
    await page
      .locator(".flowpane .grp button")
      .first()
      .evaluate((el) => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
        (el as HTMLElement).focus();
      });
    await expect.poll(() => state(page)).toBe("slim");
    // Its picker, by its key, in a header that shows while it's open
    await page.keyboard.press("KeyC");
    await page.waitForTimeout(400);
    expect(
      await page
        .locator(".zfull")
        .evaluate((el) => getComputedStyle(el).opacity)
    ).toBe("1");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    expect(
      await page
        .locator(".zfull")
        .evaluate((el) => getComputedStyle(el).opacity)
    ).toBe("0");
  });

  test("every frame of the fold and of the way back, a line of code goes one way, no step past the slide's own", async ({
    page,
  }) => {
    await open(page, long("#review"), "dark", undefined, undefined, false);
    await page.locator(".chgpane").evaluate((el) => (el.scrollTop = 5000));
    await page.waitForTimeout(900);
    for (const folded of [true, false]) {
      const tops = await page.evaluate(
        () =>
          new Promise<number[]>((done) => {
            const r = document
              .querySelector(".chgpane")!
              .getBoundingClientRect();
            const el = document
              .elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)!
              .closest(".cl")!;
            const out: number[] = [];
            const t0 = performance.now();
            document.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "z",
                code: "KeyZ",
                altKey: true,
                bubbles: true,
              })
            );
            const step = () => {
              out.push(el.getBoundingClientRect().top);
              if (performance.now() - t0 < 500) {
                requestAnimationFrame(step);
              } else {
                done(out);
              }
            };
            requestAnimationFrame(step);
          })
      );
      const way = folded ? -1 : 1;
      tops.slice(1).forEach((t, i) => {
        expect((t - tops[i]!) * way).toBeGreaterThanOrEqual(-0.5);
      });
      // The app's bars, 101 px, and the header's 69 cut to 33
      expect((tops.at(-1)! - tops[0]!) * way).toBeGreaterThan(100);
      expect((tops.at(-1)! - tops[0]!) * way).toBeLessThan(138 * 1.1);
      await page.waitForTimeout(900);
    }
  });

  for (const autoZen of [false, true]) {
    test(`Squeeze more, auto zen ${autoZen ? "on" : "off"}: a scroll up brings the header back whole, room made for it, down to the page's top; a scroll down slims it, and a new view starts slim`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await open(page, long("#review"), "dark", undefined, undefined, false, {
        squeeze: true,
        autoZen,
        lines: "whole",
      });
      const at = async () => ({
        state: await state(page),
        zen: await page.evaluate(() =>
          document.documentElement.classList.contains("zen")
        ),
      });
      const wheel = async (dy: number) => {
        for (let i = 0; i < 6; i++) {
          await page.mouse.wheel(0, dy / 6);
          await page.waitForTimeout(30);
        }
        await page.waitForTimeout(900);
      };
      await page.mouse.move(1200, 700);
      expect(await at()).toEqual({ state: "slim", zen: false });
      await wheel(900);
      expect(await at()).toEqual({ state: "slim", zen: autoZen });
      await wheel(-120);
      expect(await at()).toEqual({ state: undefined, zen: false });
      // Whole, in its own room: the panes start under it
      const room = () =>
        page.evaluate(() => {
          const full = document
            .querySelector(".zfull")!
            .getBoundingClientRect();
          const panes = document
            .querySelector(".zhead")!
            .nextElementSibling!.getBoundingClientRect();
          return { tall: full.height > 40, under: panes.top - full.bottom };
        });
      const whole = await room();
      expect(whole.tall).toBe(true);
      expect(Math.abs(whole.under)).toBeLessThan(1);
      await wheel(-2000);
      expect(await at()).toEqual({ state: undefined, zen: false });
      expect(Math.abs((await room()).under)).toBeLessThan(1);
      await wheel(600);
      expect(await at()).toEqual({ state: "slim", zen: autoZen });
      // Whole again, then another view: slim
      await wheel(-120);
      expect((await at()).state).toBeUndefined();
      await page.keyboard.press("Digit4");
      await expect(page).toHaveURL(/#diff/);
      await expect.poll(() => state(page)).toBe("slim");
      expect(errors).toEqual([]);
    });
  }

  test("Squeeze more: slim out of zen as in it, and slimmer; the pointer resting on the line opens the header, one passing over it doesn't", async ({
    page,
  }) => {
    await open(page, long("#review"), "dark", undefined, undefined, false, {
      squeeze: true,
      autoZen: false,
      lines: "whole",
    });
    await page.locator(".chgpane").evaluate((el) => (el.scrollTop = 1500));
    await page.waitForTimeout(500);
    const slim = { line: 79 + 28, full: 0, pane: 0, file: 79 + 28 + 26 };
    expect(await bars(page)).toEqual(slim);
    const was = await line(page);
    // On its way to the tabs
    await page.mouse.move(1200, 600);
    await page.mouse.move(1200, 105);
    await page.mouse.move(1200, 60);
    await page.waitForTimeout(400);
    expect(await state(page)).toBe("slim");
    await page.mouse.move(1200, 105);
    await expect.poll(() => state(page)).toBe("peek");
    await page.waitForTimeout(400);
    expect((await bars(page)).line).toBe(0);
    expect(await line(page)).toEqual(was);
    await page.mouse.move(1200, 700);
    await expect.poll(() => state(page)).toBe("slim");
    // In zen, the bars gone too, and back
    await page.keyboard.press("Alt+KeyZ");
    await page.waitForTimeout(700);
    expect(await bars(page)).toEqual({ ...slim, line: 28, file: 28 + 26 });
    await page.keyboard.press("Alt+KeyZ");
    await page.waitForTimeout(700);
    expect(await bars(page)).toEqual(slim);
  });
});

test.describe("round 19's frame (ADR-141)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const REVIEW = "#review?entry=branch%3Awt%2Fbig&doc=docs%2Fbrew.md&node=0.2";

  for (const width of [390, 1440]) {
    test(`${width}px: PRs, Files and Docs at the right, the number row going to each in its place on screen`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, "#overview");
      const tabs = page.locator("nav.tabs .tab");
      for (const [i, name] of [
        "Overview",
        "Review",
        "Wizard",
        "Diff",
        "PRs",
        "Files",
        "Docs",
      ].entries()) {
        await page.keyboard.press(`Digit${i + 1}`);
        await expect(tabs.nth(i)).toHaveAttribute("aria-label", name);
        await expect(tabs.nth(i)).toHaveAttribute("aria-current", "page");
      }
      const edge = await tabs
        .last()
        .evaluate((el) => innerWidth - el.getBoundingClientRect().right);
      expect(edge).toBeLessThanOrEqual(16);
      const gap = await tabs.evaluateAll(
        (els) =>
          els[4]!.getBoundingClientRect().left -
          els[3]!.getBoundingClientRect().right
      );
      expect(gap).toBeGreaterThan(width < 900 ? 24 : 400);
      expect(await overflow(page)).toEqual([]);
    });
  }

  test("the legend beside Help, an icon alone; H opens it under its button and shuts it", async ({
    page,
  }) => {
    await open(page, REVIEW);
    const legend = page.locator(".topbar .lgdbtn");
    await expect(legend).toHaveText("");
    expect(
      await legend.evaluate((el) =>
        [...el.parentElement!.children].at(-1)!.getAttribute("aria-label")
      )
    ).toBe("Keyboard shortcuts");
    await expect(page.locator("nav.tabs .btn")).toHaveCount(0);
    await page.keyboard.press("KeyH");
    const box = page.locator("#dotkey");
    await expect(box).toBeVisible();
    await page.waitForTimeout(400);
    const at = (await box.boundingBox())!;
    const by = (await legend.boundingBox())!;
    expect(at.y).toBeGreaterThanOrEqual(by.y + by.height);
    expect(Math.abs(at.x + at.width - by.x - by.width)).toBeLessThan(2);
    await page.keyboard.press("KeyH");
    await expect(box).toBeHidden();
  });

  test("Settings' search: open, you type at once, both tabs' rows left by their words, a letter left out too, Enter on to the first; Esc empties it, then closes", async ({
    page,
  }) => {
    await open(page, REVIEW);
    await page.keyboard.press("KeyP");
    const field = page.getByRole("searchbox", { name: "Search the settings" });
    const rows = page.locator(".sbody2 .srow .sl");
    await page.keyboard.type("marks");
    await expect(field).toHaveValue("marks");
    // One of the Project tab's, and System's whose words hold it
    await expect(rows.filter({ hasText: "Review marks" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Double Space" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Theme" })).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => CSS.highlights.get("set-all")?.size ?? 0))
      .toBeGreaterThan(1);
    await field.fill("dble spce");
    await expect(rows.filter({ hasText: "Double Space" })).toHaveCount(1);
    await field.fill("ferry");
    await expect(page.getByText("Nothing called that.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("");
    await expect(rows.first()).toHaveText("Theme");
    // Empty, → and ← turn the tabs. From a row, / or a letter the dialog has no key for goes back to it; its first row left takes A
    // and D
    const tab = page.locator(".settings [role=tab][aria-selected=true]");
    await page.keyboard.press("ArrowRight");
    await expect(tab).toHaveText(/^Project/);
    await page.keyboard.press("ArrowLeft");
    await expect(tab).toHaveText("System");
    await page.keyboard.press("ArrowDown");
    await expect(field).not.toBeFocused();
    await page.keyboard.press("Slash");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("KeyU");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("u");
    await field.fill("wrap");
    await page.keyboard.press("Enter");
    const wrap = page.getByRole("switch", { name: "Wrap long lines of code" });
    await expect(wrap).toBeFocused();
    await page.keyboard.press("KeyD");
    await expect(wrap).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("KeyA");
    await expect(wrap).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await expect(page.locator(".modal.settings")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".modal.settings")).toHaveCount(0);
    // Closed, the keys are where they were as it opened
    await open(page, "#overview");
    await page.keyboard.press("KeyS");
    const row = page.locator(".ix-main").first();
    await expect(row).toBeFocused();
    await page.keyboard.press("KeyP");
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
  });

  test("Help's search goes over the keys, the legend and the tours at once, a letter left out too; a tab ends it, a tour's step starts it", async ({
    page,
  }) => {
    await open(page, REVIEW);
    await page.keyboard.press("F1");
    const field = page.getByRole("searchbox", { name: "Search the help" });
    const found = page.locator(".hfound");
    await page.keyboard.type("reviewed");
    await expect(field).toHaveValue("reviewed");
    await expect(
      found.locator("h4", { hasText: /^Everywhere: / }).first()
    ).toBeVisible();
    await expect(
      found.locator(".krow", { hasText: "Mark what you picked reviewed" })
    ).not.toHaveCount(0);
    await expect(found.locator(".dk").first()).toBeVisible();
    await expect(found.locator(".tours button").first()).toBeVisible();
    await expect(page.locator(".modal [aria-selected=true]")).toHaveCount(0);
    // A key by its cap, and a word with a letter left out
    await field.fill("alt z");
    await expect(found.locator(".krow").first()).toContainText("Zen mode");
    await field.fill("whtespace");
    await expect(
      found.locator(".krow", { hasText: "whitespace-only" }).first()
    ).toBeVisible();
    await field.fill("ferry");
    await expect(found).toHaveText("Nothing in Help says “ferry”.");
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("");
    await expect(page.locator(".modal [aria-selected=true]")).toHaveText(
      "Legend"
    );
    await field.fill("tree motions");
    await found.locator(".tours button", { hasText: "Tree motions" }).click();
    await expect(page.locator(".modal")).toHaveCount(0);
    await expect(page.locator(".tour-card")).toContainText("Tree motions");
  });

  test("W and S walk every row of the settings, each in turn", async ({
    page,
  }) => {
    await open(page, "#overview");
    await page.keyboard.press("KeyP");
    const rows = await page
      .locator(".sbody2 .srow:has(.sc button, .sc input) .sl")
      .allTextContents();
    expect(rows.length).toBeGreaterThan(20);
    const seen: string[] = [];
    for (let i = 0; i < rows.length + 4; i++) {
      // Out of the search, on to the first row; then the keys
      await page.keyboard.press(i ? "KeyS" : "ArrowDown");
      seen.push(
        await page.evaluate(
          () =>
            document.activeElement?.closest(".srow")?.querySelector(".sl")
              ?.textContent ?? ""
        )
      );
    }
    expect([...new Set(seen)]).toEqual(rows);
  });

  test("the tour declined: where to find it later, its keys inside its card", async ({
    page,
  }) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, "#overview", "dark", undefined, undefined, false, {
        toured: false,
      });
      await page.locator(".tour-offer button", { hasText: "No" }).click();
      const card = page.locator(".tour-offer[role=status]");
      await expect(card.locator("kbd").first()).toBeVisible();
      expect(
        await card.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [...el.querySelectorAll("kbd")].every((k) => {
            const b = k.getBoundingClientRect();
            return b.left >= r.left + 8 && b.right <= r.right - 8;
          });
        })
      ).toBe(true);
    }
  });

  for (const width of [1024, 1440]) {
    test(`${width}px: Show shortcuts puts each control's key on it, no bar taller and nothing past an edge; off, none`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const hash of [REVIEW, views.diff, views.files, views.prs]) {
        await open(page, hash, "dark", undefined, undefined, true, {
          showKeys: true,
        });
        if (hash === views.diff) {
          await page.keyboard.press("KeyS");
          await page.waitForTimeout(400);
        }
        const caps = await page.evaluate(() => {
          const shown = [
            ...document.querySelectorAll<HTMLElement>("[data-cap]"),
          ].filter(
            (el) =>
              el.getClientRects().length > 0 &&
              getComputedStyle(el, "::after").content !== "none"
          );
          return shown.map((el) => el.dataset.cap);
        });
        expect(caps).toEqual(expect.arrayContaining(["1", "7", "H", "?"]));
        expect(await overflow(page)).toEqual([]);
        // The top bar and the tabs as tall as without them, no row wrapped
        expect(
          await page.locator(".topbar").evaluate((el) => el.offsetHeight)
        ).toBe(101);
      }
      await expect(page).toHaveScreenshot(`shortcuts-${width}.png`);
      await open(page, REVIEW);
      expect(
        await page
          .locator(".tab")
          .first()
          .evaluate((el) => getComputedStyle(el, "::after").content)
      ).toBe("none");
    });
  }

  test("the tour's last step asks for the keys on the buttons, and sets it as it's pressed", async ({
    page,
  }) => {
    await open(page, "#overview", "dark", undefined, undefined, false, {
      toured: false,
    });
    await page.locator(".tour-offer button", { hasText: "Yes" }).click();
    const n = page.locator(".tour-card .tour-h .tour-n");
    await expect(n).toHaveText(/^1 of /);
    const all = Number((await n.textContent())!.split(" ").at(-1));
    for (let i = 1; i < all; i++) {
      await expect(page.locator(".tour-ask")).toHaveCount(0);
      await page.keyboard.press("KeyD");
      await expect(n).toHaveText(`${i + 1} of ${all}`);
    }
    await page.locator(".tour-ask button", { hasText: "Yes" }).click();
    await expect(page.locator("html")).toHaveClass(/show-keys/);
    await page.locator(".tour-ask button", { hasText: "No" }).click();
    await expect(page.locator("html")).not.toHaveClass(/show-keys/);
  });
});

test.describe("the changed files' panel at its own width (ADR-135)", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  for (const view of ["diff", "review"]) {
    test(`${view}: every file's name reads, however deep`, async ({ page }) => {
      await open(
        page,
        `#${view}?entry=commit%3A${process.env.TREEFY_E2E_DEEP}`
      );
      if (view === "review") {
        await page.keyboard.press("KeyX");
      }
      await page.locator(".filespane .xr.file").first().waitFor();
      const seen = await page.evaluate(() => {
        const pane = document.querySelector(".filespane")!;
        const { left } = pane.getBoundingClientRect();
        const right =
          left +
          (pane.clientWidth + 1) *
            Number(document.documentElement.style.zoom || 1);
        return [...pane.querySelectorAll(".xr.file")].map((row) => {
          const n = row.querySelector(".xn")!;
          return {
            name: n.textContent,
            // Whole, or a good part of it: ten letters or more
            reads: n.scrollWidth <= n.clientWidth || n.clientWidth >= 72,
            check:
              row.querySelector(".ck")!.getBoundingClientRect().right <= right,
          };
        });
      });
      expect(seen.length).toBeGreaterThan(20);
      expect(seen.filter((x) => !(x.reads && x.check))).toEqual([]);
    });
  }
});

/** The run's key and the server's origin, from the link the server printed (e2e/setup.ts). */
function server() {
  const link = new URL(process.env.TREEFY_E2E_URL!);
  return {
    origin: link.origin,
    headers: { authorization: `Bearer ${link.searchParams.get("key")}` },
  };
}

/** Serves harbor-root and its submodules harbor-api and harbor-web beside the sample, teapot linked to harbor-api (e2e/setup.ts). */
async function serveHarbor(page: Page) {
  const { origin, headers } = server();
  const post = async (path: string, data: object) => {
    const r = await page.request.post(`${origin}${path}`, { data, headers });
    expect(r.ok()).toBe(true);
  };
  for (const at of ["API", "ROOT", "WEB"]) {
    await post("/api/projects", { path: process.env[`TREEFY_E2E_${at}`] });
  }
  await post("/api/linked?project=harbor-api", {
    name: "teapot",
    path: process.env.TREEFY_E2E_TEAPOT,
  });
}

// Last, as they serve more repos than the sample: a worker runs the tests in this order, so each before them sees the sample alone
for (const width of [390, 1440]) {
  test.describe(`Overview of a repo with a history, ${width}px`, () => {
    // Tall enough to hold the whole page, its right column's cards too
    test.use({ viewport: { width, height: width < 900 ? 3000 : 1700 } });

    for (const theme of ["light", "dark"] as const) {
      test(`${theme}: each page of recent commits loads with no hover; its numbers, parent, linked repo and contributors`, async ({
        page,
      }) => {
        await serveHarbor(page);
        await open(page, "#overview", theme, "harbor-api");
        const commits = page.locator(".entries");
        // Every row on the page read by itself: no skeleton waits on a hover
        await expect(commits.locator(".skel")).toHaveCount(0);
        await expect(commits.locator(".entry")).toHaveCount(5);
        expect(await overflow(page)).toEqual([]);
        await expect(page).toHaveScreenshot(`history-${width}-${theme}.png`);
        await commits.getByRole("button", { name: "Next" }).click();
        await expect(commits.locator(".skel")).toHaveCount(0);
        await expect(commits.locator(".entry")).toHaveCount(10);
        await page.waitForTimeout(400);
        await expect(commits).toHaveScreenshot(
          `history-commits-2-${width}-${theme}.png`
        );
      });
    }
  });
}

test.describe("many windows of the app at once", () => {
  test("the seventh opens, and the first still reads and saves: a browser opens six connections to a server at most, for them all", async ({
    context,
    page,
  }) => {
    test.slow();

    await open(page, views.review);
    for (let i = 2; i <= 7; i++) {
      const next = await context.newPage();
      await next.goto(process.env.TREEFY_E2E_URL!);
      await next.locator(".topbar").waitFor();
    }
    const asked = await page.evaluate(async () => {
      const r = await fetch("/api/version", {
        headers: {
          authorization: `Bearer ${sessionStorage.getItem("treefy:key")}`,
        },
        signal: AbortSignal.timeout(20_000),
      });
      return r.status;
    });
    expect(asked).toBe(200);
  });
});

test.describe("the project switcher", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: each submodule a step in under its superproject`, async ({
      page,
    }) => {
      await serveHarbor(page);
      await open(page, "#overview", theme);
      await page.locator(".topbar [aria-label='Switch project']").click();
      const rows = page.locator(".pjs .pj");
      await expect(rows).toHaveCount(4);
      await page.waitForTimeout(300);
      await expect(page.locator(".menu")).toHaveScreenshot(
        `switcher-${theme}.png`
      );
    });
  }

  test("two quick moves: the list keeps the second's order when the first's answer comes back last (round 15)", async ({
    page,
  }) => {
    await serveHarbor(page);
    await open(page, "#overview");
    // Both saves reach the server in order; the first's answer is held until the second's is in
    let held: (() => Promise<void>) | undefined;
    let both = false;
    await page.route("**/api/projects/order", async (route) => {
      if (route.request().method() !== "PUT") {
        return route.fallback();
      }
      const got = await route.fetch();
      if (!held) {
        held = () => route.fulfill({ response: got });
        return;
      }
      await route.fulfill({ response: got });
      await page.waitForTimeout(100);
      await held();
      both = true;
    });
    const order = () =>
      page
        .locator(".pjs .pj")
        .evaluateAll((all) =>
          all.map((p) => (p as HTMLElement).dataset.project)
        );
    await page.locator(".topbar [aria-label='Switch project']").click();
    const start = ["tea-timer", "harbor-root", "harbor-api", "harbor-web"];
    await expect.poll(order).toEqual(start);
    // harbor-api down past harbor-web, then at once back up
    await page.locator('[data-project="harbor-api"] > .pj-row > .mi').focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect
      .poll(order)
      .toEqual(["tea-timer", "harbor-root", "harbor-web", "harbor-api"]);
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(() => both).toBe(true);
    await page.waitForTimeout(300);
    // v0.34.0 drew the first save's answer, the older order, once it came
    expect(await order()).toEqual(start);
  });

  // Its order kept by the server: the last test of the file, as it changes the order the ones after would see
  test("Alt and ↓ and a drag reorder it, a root with its submodules and a submodule among its siblings; a reload keeps the order", async ({
    page,
  }) => {
    await serveHarbor(page);
    await open(page, "#overview");
    const order = () =>
      page
        .locator(".pjs .pj")
        .evaluateAll((all) =>
          all.map((p) => (p as HTMLElement).dataset.project)
        );
    const menu = page.locator(".topbar [aria-label='Switch project']");
    await menu.click();
    await expect
      .poll(order)
      .toEqual(["tea-timer", "harbor-root", "harbor-api", "harbor-web"]);
    // The keyboard's way: tea-timer down past harbor-root, its submodules with it
    await page.locator('[data-project="tea-timer"] > .pj-row > .mi').focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect
      .poll(order)
      .toEqual(["harbor-root", "harbor-api", "harbor-web", "tea-timer"]);
    await expect(
      page.locator('[data-project="tea-timer"] > .pj-row > .mi')
    ).toBeFocused();
    // The pointer's: harbor-web dragged by its grip above harbor-api, its sibling
    const grip = page.locator(
      '[data-project="harbor-web"] > .pj-row > .pj-grip'
    );
    const above = await page
      .locator('[data-project="harbor-api"] > .pj-row')
      .boundingBox();
    const at = await grip.boundingBox();
    await page.mouse.move(at!.x + at!.width / 2, at!.y + at!.height / 2);
    await page.mouse.down();
    await page.mouse.move(at!.x + at!.width / 2, above!.y + 4, { steps: 8 });
    await expect(page.locator(".pj.lifted")).toHaveCount(1);
    await page.mouse.up();
    await expect
      .poll(order)
      .toEqual(["harbor-root", "harbor-web", "harbor-api", "tea-timer"]);
    await page.reload();
    await page.locator(".topbar").waitFor();
    await menu.click();
    await expect
      .poll(order)
      .toEqual(["harbor-root", "harbor-web", "harbor-api", "tea-timer"]);
  });
});

/** Serves ferry, a clone of a bare origin, and its submodule with a long name (e2e/setup.ts); after the switcher's order test, which sees no more than harbor's. */
async function serveFerry(page: Page) {
  const { origin, headers } = server();
  for (const at of ["FERRY", "SCHED"]) {
    const r = await page.request.post(`${origin}/api/projects`, {
      data: { path: process.env[`TREEFY_E2E_${at}`] },
      headers,
    });
    expect(r.ok()).toBe(true);
  }
}

test.describe("the project switcher as wide as its names (round 13)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: a long nested name on one line, "current" and × in their places`, async ({
      page,
    }) => {
      await serveFerry(page);
      await open(page, "#overview", theme, "ferry-tide-window-scheduler");
      await page.locator(".topbar [aria-label='Switch project']").click();
      const row = page.locator(
        '[data-project="ferry-tide-window-scheduler"] > .pj-row'
      );
      await expect(row.locator(".pj-name")).toHaveText(
        "ferry-tide-window-scheduler"
      );
      const fits = await row.evaluate((r) => {
        const name = r.querySelector<HTMLElement>(".pj-name")!;
        const tag = r.querySelector<HTMLElement>(".mi .faint")!;
        const a = name.getBoundingClientRect();
        const b = tag.getBoundingClientRect();
        return {
          whole: name.scrollWidth <= name.clientWidth,
          oneLine: a.height < 24,
          beside: Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) < 4,
        };
      });
      expect(fits).toEqual({ whole: true, oneLine: true, beside: true });
      expect(await overflow(page)).toEqual([]);
      await page.waitForTimeout(300);
      // Its own block of the list: the repos beside it are whichever its worker served before
      await expect(page.locator('[data-project="ferry"]')).toHaveScreenshot(
        `switcher-wide-${theme}.png`
      );
    });
  }
});

test.describe("the change switcher, hybrid: here, origin or both (round 13)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: after the sync, a branch only origin has is listed and reviewed as origin has it; each branch marked by where it is`, async ({
      page,
    }) => {
      await serveFerry(page);
      await open(page, "#diff?entry=branch%3Awt%2Flocal-only", theme, "ferry");
      const menu = page.locator(
        ".topbar [aria-label='Switch the change under review']"
      );
      const place = (name: string) =>
        page.locator(".menu .mi", { hasText: name }).locator(".place");
      // The sync as the project opens brings origin's new branch in; the switcher lists it once the project is read again
      await expect
        .poll(
          async () => {
            await page.keyboard.press("Escape");
            await menu.click();
            return page
              .locator(".menu .mi", { hasText: "wt/from-origin" })
              .count();
          },
          { timeout: 20_000 }
        )
        .toBe(1);
      await expect(place("wt/local-only")).toHaveText("local");
      await expect(place("wt/shared")).toHaveText("both ↑1 ↓1");
      await expect(place("wt/shared")).toHaveAttribute(
        "title",
        "Here and on origin: 1 commit ahead of origin's, 1 behind"
      );
      await expect(place("wt/from-origin")).toHaveText("origin");
      await page.waitForTimeout(300);
      await expect(page.locator(".menu")).toHaveScreenshot(
        `switcher-places-${theme}.png`
      );
      await page.locator(".menu .mi", { hasText: "wt/from-origin" }).click();
      await expect(page.locator(".dbar .dtitle")).toHaveText("wt/from-origin");
      await expect(page.locator(".chg[data-hunk]").first()).toContainText(
        "NIGHT"
      );
    });
  }
});

/** A change of the guide of long lines, or the steeper's class, picked in Diff: a card each (e2e/setup.ts). */
const wide = (file: string) =>
  `#diff?entry=commit%3A${process.env.TREEFY_E2E_WIDE}&file=${encodeURIComponent(file)}&hunk=0`;

test.describe("a file with no change of lines, and a card that can't be drawn", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const moved = () => `commit%3A${process.env.TREEFY_E2E_MOVED}`;

  for (const view of ["diff", "review"]) {
    test(`${view}: a file moved as it is, one made executable and a picture each draw their card`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await open(page, `#${view}?entry=${moved()}`);
      await expect(page.locator(".chg[data-hunk]")).toHaveCount(5);
      for (const says of [
        "renamed from docs/guide.md",
        "renamed from src/rooms/tea/leaf.ts",
        "binary",
      ]) {
        await expect(
          page.locator(".chg[data-hunk]", { hasText: says })
        ).toHaveCount(1);
      }
      expect(errors).toEqual([]);
    });
  }

  test("a card that fails to draw says so in its place, the rest of the page as it was; the picker opens whole over a short page", async ({
    page,
  }) => {
    // A call no version of treefy writes: the card it's on can't draw it
    await page.route(/\/api\/prereview\?/, (r) =>
      r.fulfill({
        json: {
          entry: "",
          title: "",
          written: "2026-11-30T10:00:00Z",
          steps: [
            { title: "x", text: "x", call: "!", at: { file: "src/leaf.ts" } },
          ],
        },
      })
    );
    await open(page, `#diff?entry=${moved()}`);
    const broken = page.locator(".chg[data-hunk]", { hasText: "src/leaf.ts" });
    await expect(broken).toContainText("can't be drawn");
    await expect(page.locator(".chg[data-hunk]")).toHaveCount(5);
    await expect(
      page.locator(".chg[data-hunk]", { hasNotText: "can't be drawn" })
    ).toHaveCount(4);
    // A page with nothing under the bar: the menu isn't cut at the bar's foot
    await page.locator("main").evaluate((m) => m.replaceChildren());
    await page.locator("[aria-label='Switch the change under review']").click();
    const menu = page.locator(".menu");
    await expect(menu).toBeVisible();
    expect(
      await menu.evaluate((m) => {
        const r = m.getBoundingClientRect();
        return m.contains(
          document.elementFromPoint(r.x + r.width / 2, r.bottom - 8)
        );
      })
    ).toBe(true);
  });
});

for (const width of [390, 1440]) {
  test.describe(`a card's code scrolls sideways as one, ${width}px (round 14)`, () => {
    test.use({ viewport: { width, height: width < 900 ? 844 : 900 } });

    for (const theme of ["light", "dark"] as const) {
      test(`${theme}: a card of long lines has one sideways scroller, at its foot, and every block in it as wide as its widest line`, async ({
        page,
      }) => {
        await open(page, wide("docs/guide.md"), theme);
        const card = page.locator(".chg.sel:not([data-reading])");
        await card.waitFor();
        await page.waitForTimeout(300);
        const got = await card.evaluate((c) => ({
          // What scrolls sideways in it, past its width
          scrollers: [...c.querySelectorAll<HTMLElement>("*")]
            .filter(
              (el) =>
                /auto|scroll/.test(getComputedStyle(el).overflowX) &&
                el.scrollWidth > el.clientWidth + 1
            )
            .map((el) => el.classList[0]),
          // The lines above its change, the change's own and the lines below it
          blocks: c.querySelectorAll(".lines").length,
          widths: new Set(
            [...c.querySelectorAll(".cl")].map((r) =>
              Math.round(r.getBoundingClientRect().width)
            )
          ).size,
        }));
        expect(got).toEqual({ scrollers: ["cscroll"], blocks: 3, widths: 1 });
        await expect(page).toHaveScreenshot(`wide-card-${width}-${theme}.png`);
        // Scrolled to its end, every row drawn still reaches it: the blocks moved together, each row's color the whole way
        const ends = await card.evaluate((c) => {
          const box = c.querySelector<HTMLElement>(".cscroll")!;
          box.scrollLeft = box.scrollWidth;
          const right = Math.round(box.getBoundingClientRect().right);
          return [...c.querySelectorAll(".cl")].every(
            (r) => Math.abs(r.getBoundingClientRect().right - right) <= 1
          );
        });
        expect(ends).toBe(true);
      });
    }
  });
}

test.describe("the arrows scroll the picked card's code sideways (round 15)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("→ moves a card of long lines to the right, ← back to its start", async ({
    page,
  }) => {
    await open(page, wide("docs/guide.md"));
    const card = page.locator(".chg.sel:not([data-reading])");
    await card.waitFor();
    // v0.34.0 scrolled the card's first block, which no longer scrolls on its own (ADR-123): the code stayed where it was
    const left = () =>
      card.locator(".cscroll").evaluate((el) => Math.round(el.scrollLeft));
    await page.keyboard.press("ArrowRight");
    await expect.poll(left).toBeGreaterThan(50);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(left).toBe(0);
  });
});

test.describe("a change's colors come from its whole file (round 14)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a method's lines in a hunk under its class's own line read as a method's, the lines before the change and after it", async ({
    page,
  }) => {
    await open(page, wide("src/steeper.ts"));
    const word = (line: string, w: string) =>
      page
        .locator(".chg.sel .hpart .cl", { hasText: line })
        .locator(".src span", { hasText: new RegExp(`^${w}$`) });
    // Colored as the hunk alone, these were plain: no class around them, a method's header read as a call
    await expect(word("protected async steep", "protected")).toHaveCount(1);
    await expect(word("protected async steep", "async")).toHaveCount(1);
    await expect(word("const start = await", "const")).toHaveCount(1);
    await expect(word("this.left = tea.steep", "this")).toHaveCount(1);
    await expect(word("await this.wait({ until", "await")).toHaveCount(1);
  });
});

test.describe("color themes, each a palette in light and dark (round 14)", () => {
  for (const colors of ["kiln", "sage"]) {
    for (const theme of ["light", "dark"] as const) {
      for (const width of [390, 1440]) {
        test.describe(`${colors}, ${width}px, ${theme}`, () => {
          test.use({ viewport: { width, height: width < 900 ? 844 : 900 } });

          const shown = Object.entries(views).filter(
            ([name]) =>
              ["review", "diff"].includes(name) ||
              (width > 900 && name === "prs")
          );
          for (const [name, hash] of shown) {
            test(`${name}: in its palette, nothing past the window's edge`, async ({
              page,
            }) => {
              await open(page, hash, theme, undefined, colors);
              expect(await overflow(page)).toEqual([]);
              await expect(page).toHaveScreenshot(
                `${colors}-${name}-${width}-${theme}.png`
              );
            });
          }
        });
      }
    }
  }

  test.describe("picked", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("Settings' swatches pick one, A and D one along; the page and its code wear it, treefy's none", async ({
      page,
    }) => {
      await open(page, views.diff, "light");
      const html = page.locator("html");
      const keyword = page.locator('.src [style*="--syn-keyword"]').first();
      const color = () => keyword.evaluate((el) => getComputedStyle(el).color);
      const bg = () =>
        page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      // treefy's: the tokens' white page, GitHub's keyword red
      expect(await color()).toBe("rgb(207, 34, 46)");
      expect(await bg()).toBe("rgb(255, 255, 255)");
      await page.keyboard.press("KeyP");
      const pick = (name: string) =>
        page.locator(".swpick .seg button", { hasText: name });
      await expect(pick("treefy")).toHaveAttribute("aria-pressed", "true");
      // The dialog done opening first: a click while it moves in has Playwright scroll its body
      await page.waitForTimeout(400);
      await pick("Kiln").click();
      await expect(html).toHaveAttribute("data-colors", "kiln");
      await expect(pick("Kiln")).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".srow", { has: pick("Kiln") })).toContainText(
        "Kiln, warm"
      );
      await expect.poll(color).toBe("rgb(163, 58, 20)");
      await expect.poll(bg).toBe("rgb(251, 248, 243)");
      // Each swatch shows its own palette's panes' ground, whatever the page wears
      const ground = (name: string) =>
        pick(name)
          .locator(".cswatch")
          .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await ground("treefy")).toBe("rgb(246, 246, 248)");
      expect(await ground("Ink")).toBe("rgb(243, 243, 243)");
      expect(await ground("Tarn")).toBe("rgb(237, 241, 246)");
      await page.waitForTimeout(400);
      await expect(page.locator(".modal.settings")).toHaveScreenshot(
        "colors-settings-kiln-light.png"
      );
      await page.keyboard.press("KeyD");
      await expect(html).toHaveAttribute("data-colors", "tarn");
      // A press lands once the fade has the page: a frame after the one before
      await page.keyboard.press("KeyA");
      await expect(html).toHaveAttribute("data-colors", "kiln");
      await page.keyboard.press("KeyA");
      await expect(html).not.toHaveAttribute("data-colors");
      expect(await color()).toBe("rgb(207, 34, 46)");
    });

    test("the box's Switch color theme goes one along and says which; the dark keeps the palette", async ({
      page,
    }) => {
      await open(page, views.diff, "dark", undefined, "tarn");
      expect(
        await page.evaluate(
          () => getComputedStyle(document.body).backgroundColor
        )
      ).toBe("rgb(14, 20, 27)");
      await page.keyboard.press("Control+k");
      await page.locator(".palette input").fill("switch color theme");
      await page.keyboard.press("Enter");
      await expect(page.locator("html")).toHaveAttribute("data-colors", "sage");
      await expect(page.locator(".toast").last()).toContainText("Colors: Sage");
    });
  });
});

test.describe("keys and a pointer react-doctor asked for", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a scope held at the code's top goes back to its line on Space, as on Enter", async ({
    page,
  }) => {
    await open(
      page,
      `#files?entry=commit%3A${process.env.TREEFY_E2E_SHELVES}&file=src%2Fshelves.ts&side=head`
    );
    const body = page.locator(".vbody");
    await page.locator('.vbody .fl[data-line="1"]').waitFor();
    // Inside the first shelf's put, its class and its method held at the top
    await body.evaluate((el) => {
      const row = el.querySelector(".fl")!.getBoundingClientRect().height;
      el.scrollTop = 10 * row;
    });
    const held = page.locator(".ss-l").first();
    await expect(held).toBeVisible();
    const line = Number(await held.locator(".ln").textContent());
    await held.focus();
    await page.keyboard.press("Space");
    await expect(page.locator(".ss-l")).toHaveCount(0);
    const top = await body.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return Number(
        document
          .elementFromPoint(b.left + 100, b.top + 4)
          ?.closest<HTMLElement>(".fl")?.dataset.line
      );
    });
    expect(top).toBe(line);
  });

  test("nothing in an atlas moves on a layer of the graphics card, as its shape comes in nor as a node is hovered: one there puts all drawn after it on layers too", async ({
    page,
  }) => {
    // What moves in the map, and what of it by a property the browser gives a layer for
    const moving = () =>
      page.evaluate(() => {
        const all = document.getAnimations().flatMap((a) => {
          const effect = a.effect as KeyframeEffect;
          return effect.target?.closest(".atlas-stage .graph") ? [effect] : [];
        });
        const layered = all.filter((effect) =>
          effect
            .getKeyframes()
            .some((k) =>
              ["opacity", "transform", "scale", "translate", "rotate"].some(
                (x) => x in k
              )
            )
        );
        return {
          all: all.length,
          layered: layered.map((x) => x.target!.getAttribute("class")),
        };
      });
    await open(page, "#docs");
    // Another shape's lines come in, as the first one's did
    await page.locator(".shapes button").nth(1).click();
    expect((await moving()).layered).toEqual([]);
    await page.waitForTimeout(1200);
    // One in sight, tied to a few of the others
    const [x, y] = await page.evaluate(() => {
      for (const n of [
        ...document.querySelectorAll(".atlas-stage .g-node .g-mk"),
      ].toReversed()) {
        const { left, top, width, height } = n.getBoundingClientRect();
        const [x, y] = [left + width / 2, top + height / 2];
        if (n.contains(document.elementFromPoint(x, y))) {
          return [x, y] as const;
        }
      }
      return [0, 0] as const;
    });
    await page.mouse.move(x, y);
    const dim = page.locator(".atlas-stage .g-node.dim").first();
    await dim.waitFor({ state: "attached" });
    const far = page.locator(
      `.g-node[data-id="${await dim.getAttribute("data-id")}"]`
    );
    const { all, layered } = await moving();
    expect(all).toBeGreaterThan(0);
    expect(layered).toEqual([]);
    await expect(far).toHaveCSS("opacity", "0.22");
    await page.mouse.move(2, 2);
    await expect(far).toHaveCSS("opacity", "1");
  });

  test("the PR atlas stops panning once the browser cancels the pointer", async ({
    page,
  }) => {
    await open(page, "#prs");
    const stage = page.locator(".atlas-stage");
    const cam = () =>
      page.locator(".atlas-stage svg > g").first().getAttribute("transform");
    // A spot of bare background, which pans: no node, control or panel under it
    const [x, y] = await stage.evaluate((el) => {
      const b = el.getBoundingClientRect();
      for (let y = b.bottom - 200; y > b.top; y -= 20) {
        for (let x = b.left + 200; x < b.right - 200; x += 20) {
          const at = document.elementFromPoint(x, y);
          if (
            el.contains(at) &&
            !at!.closest(".a-doc, .atlas-float, .atlas-tools, button, input")
          ) {
            return [x, y];
          }
        }
      }
      return [0, 0];
    });
    const start = await cam();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y - 40, { steps: 4 });
    const panned = await cam();
    expect(panned).not.toBe(start);
    await stage.dispatchEvent("pointercancel", {
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
    });
    await page.mouse.move(x + 160, y - 160, { steps: 4 });
    expect(await cam()).toBe(panned);
    await page.mouse.up();
  });

  test("Enter while an IME composes leaves the session's name being typed", async ({
    page,
  }) => {
    await open(page, views.review);
    await page.keyboard.press("t");
    await page.locator(".dockt").dblclick();
    const name = page.locator(".dname");
    await name.fill("お茶");
    await name.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    await expect(name).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("Enter while an IME composes leaves the box open, its pick not taken", async ({
    page,
  }) => {
    await open(page, views.review);
    await page.keyboard.press("Control+Shift+KeyP");
    await page.keyboard.type("Flags");
    await expect(page.locator(".palette .pi.on .pl")).toHaveText(/^Flags/);
    await page
      .locator(".palette input")
      .dispatchEvent("keydown", { key: "Enter", isComposing: true });
    await expect(page.locator(".palette")).toBeVisible();
    await expect(page.locator(".flags")).toHaveCount(0);
  });
});

/** Serves quay, a workspace whose work is in the repos inside it (e2e/setup.ts), and opens it at a route. */
async function openQuay(page: Page, hash: string, theme?: "light" | "dark") {
  const { origin, headers } = server();
  const r = await page.request.post(`${origin}/api/projects`, {
    data: { path: process.env.TREEFY_E2E_QUAY },
    headers,
  });
  expect(r.ok()).toBe(true);
  await open(page, hash, theme, "quay");
}

/**
 * quay's PRs as GitHub would list them, made up: No bell between ten and six in both of its repos, the empty berth's in one; with
 * `more`, by a PR's id, what else one says.
 */
async function quayPrs(page: Page, more: Record<string, object> = {}) {
  const pr = (
    repo: string,
    number: number,
    head: string,
    title: string,
    own: object = {}
  ) => ({
    id: `pr:${repo}:${number}`,
    number,
    title,
    state: "open",
    base: "main",
    head,
    entry: `branch:${head}`,
    created: "2026-11-28T10:00:00Z",
    url: `https://example.com/${repo}/${number}`,
    additions: 3,
    deletions: 1,
    files: [],
    mentions: [],
    repo,
    ...own,
    ...more[`pr:${repo}:${number}`],
  });
  const prs = [
    pr("quay-api", 12, "wt/quiet-bells", "feat: no bell between ten and six", {
      author: "sam-lee",
    }),
    pr("quay-api", 14, "wt/empty-berth", "An empty berth says so", {
      author: "robin-ash",
      files: ["src/berths.ts"],
      labels: ["harbor board"],
    }),
    pr("quay-api", 9, "wt/tide-table", "The tide table reads faster", {
      state: "merged",
      entry: undefined,
    }),
    pr("quay-web", 5, "wt/quiet-bells", "The page's bell rests too", {
      base: "next",
    }),
  ];
  const graphs = ["quay-api", "quay-web"].map((repo) => ({
    repo,
    base: "main",
    on: "main",
    source: "github",
    method: "squash",
    prs: prs.filter((p) => p.repo === repo),
  }));
  await page.route(/\/api\/prs\?.*inside=1/, (r) =>
    r.fulfill({ json: graphs })
  );
  await page.route(/\/api\/pr\?/, (r) => {
    const q = new URL(r.request().url()).searchParams;
    return r.fulfill({
      json: { body: `What #${q.get("number")} does in ${q.get("repo")}.` },
    });
  });
}

test("the tour declined, the hint of where it is later reads in whole lines, at a big screen's size too", async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    screen: { width: 1920, height: 1080 },
  });
  await open(page, "#overview", "light", undefined, undefined, true, {
    toured: false,
  });
  await page.locator(".tour-offer button", { hasText: "No" }).click();
  const hint = page.locator(".tour-offer[role=status]");
  await expect(hint).toContainText("You can find it later in the box");
  const { width, height } = (await hint.boundingBox())!;
  expect(width).toBeGreaterThan(300);
  expect(height).toBeLessThan(90);
  await page.close();
});

test.describe("a workspace's PRs, in the repos inside it", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const BELLS = "entry=branch%3Awt%2Fquiet-bells";

  test("the change picker lists them all: a branch with one in each of two repos once, naming both; each branch its repo", async ({
    page,
  }) => {
    await quayPrs(page);
    await openQuay(page, `#review?${BELLS}`);
    await page.locator("[aria-label='Switch the change under review']").click();
    const row = (text: string) => page.locator(".menu .mi", { hasText: text });
    const bells = row("feat: no bell between ten and six");
    await expect(bells).toHaveCount(1);
    await expect(bells.locator(".sub")).toHaveText(
      "quay-api #12 · quay-web #5 · wt/quiet-bells"
    );
    await expect(row("#14 An empty berth says so").locator(".sub")).toHaveText(
      "quay-api · wt/empty-berth → main"
    );
    await expect(row("wt/bell-names").locator(".sub")).toHaveText(
      "quay-web · feat: bell-names"
    );
    await expect(row("The tide table")).toHaveCount(0);
  });

  test("the box finds a PR by any of its words, in any order, and says by which when its title doesn't; a branch with none, said so", async ({
    page,
  }) => {
    await quayPrs(page);
    await openQuay(page, "#overview");
    await page.keyboard.press("Control+k");
    const box = page.locator(".palette input");
    const rows = page.locator(".palette .pi");
    const found = async (q: string) => {
      await box.fill(q);
      return rows.evaluateAll((els) =>
        els.map((el) =>
          [".pl", ".ph"].map((s) => el.querySelector(s)?.textContent)
        )
      );
    };
    const bells = "feat: no bell between ten and six";
    const both = "quay-api #12 · quay-web #5 · wt/quiet-bells";
    await expect.poll(() => found("prs: six bel")).toEqual([[bells, both]]);
    expect(await found("prs: web 5")).toEqual([[bells, both]]);
    expect(await found("prs: sam-l")).toEqual([[bells, "author sam-lee"]]);
    expect(await found("prs: next bells")).toEqual([[bells, "into next"]]);
    // What its agent says it does, a label, a file of it
    expect(await found("prs: in place")).toEqual([
      [
        "#14 An empty berth says so",
        "does A berth with no ship says so, in place of nothing.",
      ],
    ]);
    expect(await found("prs: harbor")).toEqual([
      ["#14 An empty berth says so", "label harbor board"],
    ]);
    expect(await found("prs: berths.ts")).toEqual([
      ["#14 An empty berth says so", "file quay-api/src/berths.ts"],
    ]);
    // One whose branch isn't here
    expect(await found("prs: merged")).toEqual([
      [
        "#9 The tide table reads faster",
        "merged · quay-api · wt/tide-table → main",
      ],
    ]);
    // In a search of everything too
    expect(await found("tide table")).toEqual([
      [
        "#9 The tide table reads faster",
        "merged · quay-api · wt/tide-table → main",
      ],
    ]);
    expect(await found("branches: web names")).toEqual([
      ["wt/bell-names", "quay-web · feat: bell-names"],
    ]);
    // A branch with a PR is a branch too, and says it
    expect(await found("branches: quiet")).toEqual([
      ["wt/quiet-bells", `quay-api #12 · quay-web #5 ${bells}`],
    ]);
    expect(await found("prs: bell-na")).toEqual([
      ["wt/bell-names", "quay-web · feat: bell-names"],
    ]);
    await expect(page.locator(".palette .pg")).toHaveText(
      "No PR matches, but a branch does"
    );
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Fbell-names/);
  });

  test("the box finds a PR by a few letters of its repo and its number; an older one opens on GitHub, one there never was is nowhere", async ({
    page,
  }) => {
    await quayPrs(page, {
      "pr:quay-api:12": { url: "https://github.com/sample/quay-api/pull/12" },
      "pr:quay-web:5": { url: "https://github.com/sample/quay-web/pull/5" },
    });
    await openQuay(page, "#overview");
    await expect(page.locator(".mo-row")).not.toHaveCount(0);
    await page.keyboard.press("Slash");
    const field = page.locator(".palette input");
    const first = page.locator(".palette .pi").first();
    await field.fill("api#12");
    await expect(first).toContainText("no bell between ten and six");
    await expect(page.locator(".palette")).not.toContainText("On GitHub");
    await field.fill("qapi#3");
    await expect(page.locator(".palette .pg").last()).toHaveText("On GitHub");
    await expect(page.locator(".palette .pi").last()).toContainText(
      "quay-api #3"
    );
    await field.fill("api#99999");
    await expect(page.locator(".palette .pi")).toHaveCount(0);
  });

  test("Overview's right column opens with the merge order: a row a piece of work, its PRs as they merge; a press opens its review, on a PR that one's", async ({
    page,
  }) => {
    const checks = { state: "fail", pass: 1, fail: 1, pending: 0, failing: [] };
    await quayPrs(page, {
      "pr:quay-api:14": { state: "draft" },
      "pr:quay-web:5": { checks },
    });
    await openQuay(page, "#overview");
    const card = page.locator(".grid-2 > .stack").nth(1).locator("> *").first();
    await expect(card.locator("h2")).toHaveText("Merge order");
    const rows = card.locator(".mo-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveText(
      /^1The quay's bells rest between ten and six, but for a storm\.quay-api#12quay-web#5\d*\+\d+−\d+$/
    );
    // Every row as tall as the tallest
    const tall = await rows.evaluateAll((all) =>
      all.map((x) => Math.round(x.getBoundingClientRect().height))
    );
    expect(new Set(tall).size).toBe(1);
    // Its place large, cut by the row's left and foot, as the band's icons are by their cells'
    const cut = await rows.nth(0).evaluate((row) => {
      const [r, n] = [row, row.querySelector(".mo-n")!].map((el) =>
        el.getBoundingClientRect()
      );
      return {
        clips: getComputedStyle(row).overflow,
        left: n!.left < r!.left,
        foot: n!.bottom > r!.bottom,
        tall: n!.height > 50,
      };
    });
    expect(cut).toEqual({
      clips: "hidden",
      left: true,
      foot: true,
      tall: true,
    });
    await expect(rows.nth(0).locator(".pchk")).toHaveAttribute(
      "aria-label",
      "1 of 2 checks failing"
    );
    // A draft last, said so
    await expect(rows.nth(1)).toHaveText(/quay-api#14draft\d*\+\d+−\d+$/);
    expect(await overflow(page)).toEqual([]);
    await rows.nth(1).locator(".mo-pr").click();
    await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Fempty-berth/);
    await page.goBack();
    // By the keys: the last row going up, then the one above; D opens it
    await expect(rows).toHaveCount(2);
    await page.keyboard.press("w");
    await expect(rows.nth(1).locator(".mo-main")).toBeFocused();
    await page.keyboard.press("w");
    await page.keyboard.press("d");
    await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Fquiet-bells/);
  });

  test("the merge order as an agent arranged it, whatever the sizes; what it didn't place comes last, and a press asks your agent to arrange it", async ({
    page,
  }) => {
    const store = join(process.env.TREEFY_E2E_QUAY!, ".git/treefy");
    await quayPrs(page, {});
    await openQuay(page, "#overview");
    const rows = page.locator(".mo-row");
    const card = page.locator(".mo");
    await expect(card.locator(".mo-head")).toContainText("by size so far");
    await expect(rows.nth(1)).toContainText("The quay's bells");
    try {
      arrange(store, ["wt/quiet-bells"]);
      await expect(rows.nth(0)).toContainText("The quay's bells", {
        timeout: 15_000,
      });
      await expect(card.locator(".mo-head")).toContainText("1 not placed yet");
      arrange(store, ["wt/quiet-bells", "wt/empty-berth"]);
      await expect(card.locator(".mo-head .faint")).toHaveCount(0, {
        timeout: 15_000,
      });
    } finally {
      arrange(store, []);
    }
    await card.getByRole("button", { name: "Arrange" }).click();
    await expect(card.locator("[data-send]")).toHaveText("Asked");
    await expect(page.locator(".dock")).toHaveCount(0);
    await page.keyboard.press("t");
    await expect(page.locator(".dock")).toContainText(
      "Arrange the merge order"
    );
  });

  test("a sentence too long for two lines goes on over the free ones of a row made taller by another, and makes no row taller itself", async ({
    page,
  }) => {
    const says = page.locator(".mo-says").first();
    const rows = page.locator(".mo-row");
    let words = "";
    // The first row's agent says these words, as the page reads them
    await page.route(/\/api\/tasks\?/, async (route) => {
      const line = {
        after: [],
        entry: "branch:wt/empty-berth",
        repos: [],
        says: words,
        written: "2026-11-30T10:00:00Z",
      };
      await route.fulfill({ json: { lines: [line], links: [] } });
    });
    await quayPrs(page, {});
    const said = async (now: string) => {
      words = now;
      await openQuay(page, "#overview");
      await expect(says).toHaveText(now);
      return says.evaluate((x) => ({
        cut: x.scrollHeight > x.clientHeight,
        row: Math.round(x.closest(".mo-row")!.getBoundingClientRect().height),
        shown: Math.round(
          x.clientHeight /
            Number(getComputedStyle(x).lineHeight.replace("px", ""))
        ),
      }));
    };
    const long =
      "A berth with no ship says so in place of nothing, so whoever stands on the quay at night knows it's free and no ship is due before morning.";
    const two = await said(long.slice(0, 70));
    expect(two).toMatchObject({ cut: false, shown: 2 });
    expect(await said(long)).toEqual({ ...two, cut: true });
    // Whole in its tooltip while it's cut
    await rows.first().hover();
    await expect(page.locator(".mo-main").first()).toHaveAttribute(
      "title",
      long
    );
    await rows.nth(1).evaluate((x) => (x.style.minHeight = "170px"));
    await expect
      .poll(() => says.evaluate((x) => x.scrollHeight > x.clientHeight))
      .toBe(false);
    expect(Math.round((await rows.first().boundingBox())!.height)).toBe(170);
  });

  test("an agent's new line moves its row while you look, sliding there, and says why in its tooltip; one that merged leaves", async ({
    page,
  }) => {
    const store = join(process.env.TREEFY_E2E_QUAY!, ".git/treefy");
    const line = {
      after: [] as string[],
      entry: "branch:wt/empty-berth",
      repos: [],
      says: "A berth with no ship says so, in place of nothing.",
      written: "2026-11-30T10:00:00Z",
    };
    const more: Record<string, object> = {};
    await quayPrs(page, more);
    await openQuay(page, "#overview");
    const says = page.locator(".mo-says");
    const [berth, bells] = [
      line.says,
      "The quay's bells rest between ten and six, but for a storm.",
    ];
    // The smaller first, till its agent says it waits for the other
    await expect(says).toHaveText([berth, bells]);
    await page.evaluate(() => {
      const slid: string[] = [];
      const real = Element.prototype.animate;
      Element.prototype.animate = function animate(frames, how) {
        slid.push(JSON.stringify(frames));
        return real.call(this, frames, how);
      };
      Object.assign(globalThis, { slid });
    });
    const slid = () =>
      page.evaluate(() => (globalThis as unknown as { slid: string[] }).slid);
    try {
      saveTaskLine(store, { ...line, after: ["wt/quiet-bells"] });
      await expect(says).toHaveText([bells, berth], { timeout: 15_000 });
      expect(
        (await slid()).filter((f) => f.includes("translateY"))
      ).toHaveLength(2);
      await expect(page.locator(".mo-main").nth(1)).toHaveAttribute(
        "title",
        `After 1: ${bells}`
      );
    } finally {
      saveTaskLine(store, line);
    }
    await expect(says).toHaveText([berth, bells], { timeout: 15_000 });
    // Merged since: gone from the list, once it has faded
    await quayPrs(page, { "pr:quay-api:14": { state: "merged" } });
    saveTaskLine(store, { ...line, written: "2026-11-30T11:00:00Z" });
    await expect(says).toHaveText([bells], { timeout: 15_000 });
    expect((await slid()).some((f) => f.includes("opacity"))).toBe(true);
    saveTaskLine(store, line);
  });

  test("Overview: a branch with PRs in two repos is one row, held by what's wrong in either; one only origin has is a row to review", async ({
    page,
  }) => {
    await quayPrs(page, {
      "pr:quay-web:5": { state: "draft" },
      "pr:quay-api:9": {
        state: "open",
        head: "wt/tide-table",
        origin: true,
        updated: "2026-11-30T10:00:00Z",
      },
    });
    await openQuay(page, "#overview");
    const row = (text: string) => page.locator(".ix-row", { hasText: text });
    await expect(row("feat: no bell between ten and six")).toHaveCount(1);
    await expect(
      row("feat: no bell between ten and six").locator(".ix-prs > span")
    ).toHaveText(["quay-api #12", "quay-web #5draft"]);
    await expect(
      row("feat: no bell between ten and six").locator(".ix-why")
    ).toHaveText("quay-web #5 is a draft");
    const tide = row("The tide table reads faster");
    await expect(tide.locator(".ix-go")).toHaveText(/Review it/);
    await tide.locator(".ix-main").click();
    await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Ftide-table/);
    await expect(
      page.locator("[aria-label='Switch the change under review']")
    ).toContainText("#9 The tide table reads faster");
  });

  test("an action on an inner repo's PR names that repo as it asks, and runs there", async ({
    page,
  }) => {
    const sha = "a".repeat(40);
    await quayPrs(page, {
      "pr:quay-api:12": { sha, review: "approved" },
      "pr:quay-web:5": { sha, review: "approved" },
    });
    const asked: unknown[] = [];
    await page.route(/\/api\/prs\/merge\?/, (r) => {
      asked.push([
        new URL(r.request().url()).searchParams.get("repo"),
        r.request().postDataJSON(),
      ]);
      return r.fulfill({ json: {} });
    });
    await openQuay(page, "#overview");
    // Of its two, the next in the order they merge, one a press
    await page.getByRole("button", { name: "Merge quay-api #12" }).click();
    const ask = page.locator(".pask");
    await expect(ask).toContainText("Merge quay-api #12 when it's ready?");
    await ask.getByRole("button", { name: "Merge when ready" }).click();
    await expect(page.locator(".toasts, .toast").first()).toContainText(
      "Auto-merge is on for quay-api #12"
    );
    expect(asked).toEqual([
      ["quay-api", { number: 12, method: "squash", sha }],
    ]);
  });

  test("the PRs page lists every repo's PRs under its name, its map the picked one's; an inner PR picked has its card, and is found again by its address", async ({
    page,
  }) => {
    await quayPrs(page);
    await openQuay(page, "#prs");
    await expect(page.locator(".pgroup b")).toHaveText([
      "quay-api",
      "quay-web",
    ]);
    const map = page.locator(".atlas-repo");
    await expect(map).toHaveText("quay-api");
    await expect(page.locator(".g-nodes > [data-id^='pr:']")).toHaveCount(3);
    await page.locator(".pgroup", { hasText: "quay-web" }).click();
    await expect(map).toHaveText("quay-web");
    await expect(page.locator(".g-nodes > [data-id^='pr:']")).toHaveCount(1);
    await page.locator(".pitem", { hasText: "#14" }).click();
    await expect(map).toHaveText("quay-api");
    await expect(page).toHaveURL(/pr=pr%3Aquay-api%3A14/);
    await page.reload();
    await expect(page.locator(".pcard")).toContainText(
      "quay-api #14 An empty berth says so"
    );
    expect(await overflow(page)).toEqual([]);
  });

  test("every mention of a PR says how its merging stands: in the merge order, the inbox, the change's own bar and the PRs' list", async ({
    page,
  }) => {
    await quayPrs(page, {
      "pr:quay-api:12": { merge: "ready" },
      "pr:quay-web:5": { merge: "conflicts" },
      "pr:quay-api:14": { merge: "blocked", review: "required" },
    });
    await openQuay(page, "#overview");
    const mark = (within: string, text: string) =>
      page.locator(within, { hasText: text }).first().locator(".prmk");
    const said = async (
      at: ReturnType<typeof mark>,
      tone: string,
      words: string
    ) => {
      await expect(at.first()).toHaveClass(`prmk ${tone}`);
      await expect(at.first()).toHaveAttribute("aria-label", words);
    };
    const READY = "quay-api #12: open, ready to merge";
    const BAD = "quay-web #5: open, conflicts with next";
    const HELD = "quay-api #14: open, can't merge yet: it waits for a review";
    await said(mark(".mo-pr", "#12"), "ok", READY);
    await said(mark(".mo-pr", "#5"), "bad", BAD);
    await said(mark(".mo-pr", "#14"), "wait", HELD);
    await said(mark(".ix-prs > span", "#5"), "bad", BAD);
    // One icon for a change of several: the one that holds the others, each in its words
    await said(
      page
        .locator(".ix-row", { hasText: "no bell between" })
        .locator(".ix-ico .prmk"),
      "bad",
      `${READY}\n${BAD}`
    );
    await openQuay(page, "#diff?entry=branch%3Awt%2Fquiet-bells");
    await expect(page.locator(".dtitle .prr")).toHaveText([
      "quay-api #12",
      " quay-web #5",
    ]);
    await said(mark(".dtitle .prr", "#12"), "ok", READY);
    await said(mark(".dtitle .prr", "#5"), "bad", BAD);
    await openQuay(page, "#prs");
    await said(mark(".pitem", "#14"), "wait", HELD);
    await said(mark(".pitem", "#9"), "merged", "quay-api #9: merged");
    expect(await overflow(page)).toEqual([]);
  });

  test("a PR's mark sits in the middle of its circle in the inbox", async ({
    page,
  }) => {
    await quayPrs(page, {});
    await openQuay(page, "#overview");
    const icon = page.locator(".ix-ico:has(.prmk)").first();
    await expect(icon).toBeVisible();
    const [x, y] = await icon.evaluate((c) => {
      const [a, b] = [c, c.querySelector("svg")!].map((el) =>
        el.getBoundingClientRect()
      );
      return [
        a!.left + a!.right - b!.left - b!.right,
        a!.top + a!.bottom - b!.top - b!.bottom,
      ].map((d) => Math.abs(d / 2));
    });
    expect(x).toBeLessThan(0.6);
    expect(y).toBeLessThan(0.6);
  });

  test("the merge order's title stands over its card, on the line of What's next beside it", async ({
    page,
  }) => {
    await quayPrs(page, {});
    await openQuay(page, "#overview");
    const top = (name: string) =>
      page
        .getByRole("heading", { name, exact: true })
        .evaluate((h) => Math.round(h.getBoundingClientRect().top));
    await expect(page.locator(".mo-card .mo-row")).toHaveCount(2);
    await expect(page.locator(".mo-card h2, .mo-card .mo-head")).toHaveCount(0);
    expect(await top("Merge order")).toBe(await top("What's next"));
  });

  test("a PR's card keeps long paths and names inside the PRs' side, each whole over the lines it needs", async ({
    page,
  }) => {
    const deep = `src/${"harbor/".repeat(9)}berths-with-no-ship-tonight.ts`;
    await quayPrs(page, {
      "pr:quay-api:14": {
        conflicts: [
          { with: `wt/${"a-very-long-branch-".repeat(4)}name`, files: [deep] },
          { with: "main", files: ["src/berths.ts", deep] },
        ],
      },
    });
    await openQuay(page, "#prs");
    await page.locator(".pitem", { hasText: "#14" }).click();
    const card = page.locator(".pcard");
    await expect(card.locator(".pclash")).toHaveCount(2);
    const past = await card.evaluate((x) => {
      const edge = x.getBoundingClientRect().right - 16;
      return [...x.querySelectorAll("*")]
        .filter((y) => y.getBoundingClientRect().right > edge + 1)
        .map((y) => `${y.className}: ${y.textContent}`);
    });
    expect(past).toEqual([]);
    await expect(
      card.locator(".chip", { hasText: deep }).first()
    ).toBeVisible();
    // A short one is as it was, a line high
    const short = card.locator(".pclash .chip", {
      hasText: /^src\/berths.ts$/,
    });
    expect((await short.boundingBox())!.height).toBe(20);
    expect(await overflow(page)).toEqual([]);
  });

  test("Refresh, at the top right of every page: a press or its key fetches every repo and reads the PRs again; it turns meanwhile, and says a repo that couldn't be fetched", async ({
    page,
  }) => {
    await quayPrs(page, {});
    let asked = 0;
    let answer: (error?: string) => void = () => {};
    await page.route(/\/api\/sync\?/, async (r) => {
      const again =
        new URL(r.request().url()).searchParams.get("again") === "1";
      const at = new Date().toISOString();
      if (!again) {
        return r.fulfill({ json: { at, remote: true, moved: false } });
      }
      asked++;
      const error = await new Promise<string | undefined>((done) => {
        answer = done;
      });
      return r.fulfill({
        json: {
          at,
          remote: true,
          moved: false,
          ...(error && { error, failed: ["quay-web"] }),
        },
      });
    });
    await openQuay(page, "#files");
    const button = page.getByRole("button", { name: /^Refresh/ });
    await expect(button).toHaveAttribute("aria-busy", "false");
    await button.click();
    await expect(button).toHaveClass(/ busy/);
    await expect.poll(() => asked).toBe(1);
    answer();
    await expect(button).not.toHaveClass(/ busy/);
    await expect(button).toHaveAttribute(
      "data-tip",
      /^Fetch every repo, and read the PRs again\. Last: /
    );
    await page.keyboard.press("Alt+r");
    await expect.poll(() => asked).toBe(2);
    answer("quay-web: could not read from remote");
    await expect(button).toHaveClass(/ failed/);
    await expect(button).toHaveAttribute(
      "data-tip",
      "Not all fetched: quay-web: could not read from remote"
    );
  });

  test("Files with none picked opens a file its docs name, in the repo that has it", async ({
    page,
  }) => {
    await openQuay(page, "#files");
    await expect(page.locator(".fl .src").first()).toBeVisible();
    await expect(page.locator(".vbody, .viewer").first()).not.toContainText(
      "isn't on disk"
    );
  });

  test("a code reference in an inner repo's doc opens that repo's file, though another has one of its name; from its tree and from the code it names", async ({
    page,
  }) => {
    await openQuay(page, "#docs?doc=quay-web%2Fdocs%2Findex.md");
    if (!(await page.locator(".docpanel button.s-coderef").count())) {
      // Its references show with Details on
      await page.keyboard.press("Shift+KeyE");
    }
    await page.locator(".docpanel button.s-coderef").first().click();
    await expect(page).toHaveURL(/#files\?.*file=quay-web%2Fsrc%2Fbells\.ts/);
    await expect(
      page.locator(".fl .src", { hasText: "function bells" })
    ).toBeVisible();
  });

  test("Files lists what is there: a file a doc names that's nowhere is no row, nor a folder of its own", async ({
    page,
  }) => {
    await page.route(/\/api\/project\?/, async (r) => {
      const res = await r.fetch();
      const body = await res.text();
      await r.fulfill({
        response: res,
        body: body
          .replaceAll("src/berths.ts", "src/gone.ts")
          .replaceAll("The bells → src/bells.ts", "The bells → ./bells.ts"),
      });
    });
    await openQuay(page, "#files");
    const rows = page.locator(".split2 .xtree .xr");
    await expect(rows.first()).toBeVisible();
    const top = await rows.evaluateAll((all) =>
      all
        .filter((r) => (r.getAttribute("aria-level") ?? "1") === "1")
        .map((r) => (r as HTMLElement).dataset.path)
    );
    expect(top.sort()).toEqual([".gitmodules", "quay-api", "quay-web"]);
    await page.locator(".files-filter").fill("gone");
    await expect(rows).toHaveCount(0);
  });

  test("Review's PR view shows each repo's message, one after the other", async ({
    page,
  }) => {
    await quayPrs(page);
    await openQuay(page, `#review?${BELLS}&mode=pr`);
    const cards = page.locator(".prd");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("quay-api #12");
    await expect(cards.nth(0)).toContainText("What #12 does in quay-api.");
    await expect(cards.nth(1)).toContainText("quay-web #5");
    await expect(cards.nth(1)).toContainText("What #5 does in quay-web.");
    // One way out of the view, on the first
    await expect(page.locator(".prd-close")).toHaveCount(1);
  });

  test("Diff has each repo's message over the cards, the first open, the others folded to their titles", async ({
    page,
  }) => {
    await quayPrs(page);
    await openQuay(page, `#diff?${BELLS}`);
    const said = page.locator(".dmsg");
    await expect(said).toHaveCount(2);
    await expect(said.nth(0)).toContainText("What #12 does in quay-api.");
    await expect(said.nth(1)).not.toHaveAttribute("open");
    await said.nth(1).locator("summary").click();
    await expect(said.nth(1)).toContainText("What #5 does in quay-web.");
    await expect(said.nth(0)).toHaveAttribute("open");
  });
});

test("a change no tree doc explains draws the trees of its PR's message in the flow's place; a file named in one goes to its change (ADR-144)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(/\/api\/prs\?.*inside=1/, (r) =>
    r.fulfill({
      json: [
        {
          base: "main",

          repo: "quay-web",
          source: "github",
          prs: [
            {
              additions: 3,
              base: "main",
              created: "2026-11-28T10:00:00Z",
              deletions: 0,
              entry: "branch:wt/bell-names",
              files: [],
              head: "wt/bell-names",
              id: "pr:quay-web:21",
              mentions: [],
              number: 21,
              repo: "quay-web",
              state: "open",
              title: "Each bell has a name",
            },
          ],
        },
      ],
    })
  );
  await page.route(/\/api\/pr\?/, (r) =>
    r.fulfill({
      json: {
        body: "Why it changes.\n\n## Flow\n\n```tree How it is named\nA bell's name\n├── read it → src/names.ts#names\n└── none → its number\n```\n",
      },
    })
  );
  await openQuay(page, "#review?entry=branch%3Awt%2Fbell-names");
  const said = page.locator(".saidtrees");
  await expect(said.locator(".treecard")).toHaveCount(1);
  await expect(said).toContainText("A bell's name");
  await expect(said.locator(".tch")).toHaveText("How it is named");
  await said.locator("button.s-coderef").click();
  await expect(page.locator(".chg.sel")).toContainText("names.ts");
  // The words over the button that asks for the flow stay
  await expect(page.locator(".loosehelp button").last()).toContainText(
    "Ask your agent to explain it"
  );
});

test("Overview's atlas: a doc dragged stays where it's dropped, and the room around the docs drags the whole map, over a reload; a press on a doc still opens it, and one button puts all back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#overview");
  const doc = page.locator(".mini-atlas .a-doc").last();
  await doc.scrollIntoViewIfNeeded();
  const at = () => doc.getAttribute("transform");
  const own = await at();
  const box = (await doc.locator(".disc").boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y - 24, { steps: 4 });
  await expect(doc).toHaveClass(/held/);
  await page.mouse.up();
  // The drop is no press: the page is still Overview, the doc under the pointer
  await expect(page.locator(".mini-atlas")).toBeVisible();
  const moved = (await doc.locator(".disc").boundingBox())!;
  expect(Math.abs(moved.x + moved.width / 2 - x - 30)).toBeLessThan(2);
  expect(Math.abs(moved.y + moved.height / 2 - y + 24)).toBeLessThan(2);
  const put = await at();
  expect(put).not.toBe(own);
  await page.reload();
  await expect(doc).toHaveAttribute("transform", put!);

  // The room around the docs moves the whole map, and let go it opens nothing; kept over a reload too
  const map = page.locator(".mini-atlas > svg");
  const view = await map.getAttribute("viewBox");
  const room = (await page.locator(".ma-room").boundingBox())!;
  await page.mouse.move(room.x + 12, room.y + 12);
  await page.mouse.down();
  await page.mouse.move(room.x + 72, room.y + 40, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(page).toHaveURL(/#overview/);
  const gone = (await doc.locator(".disc").boundingBox())!;
  expect(Math.abs(gone.x - moved.x - 60)).toBeLessThan(4);
  expect(Math.abs(gone.y - moved.y - 28)).toBeLessThan(4);
  const panned = await map.getAttribute("viewBox");
  expect(panned).not.toBe(view);
  await page.reload();
  await expect(map).toHaveAttribute("viewBox", panned!);

  // The wheel zooms at the pointer, what's under it staying there, the page still; whole again, a wheel down is the page's
  const wide = async () =>
    Number((await map.getAttribute("viewBox"))!.split(" ")[2]);
  const whole = await wide();
  // The card slid in with the page: where it rests is what counts
  await page.waitForTimeout(600);
  const spot = (await doc.locator(".disc").boundingBox())!;
  const mid = [spot.x + spot.width / 2, spot.y + spot.height / 2] as const;
  const scrolled = () =>
    page.evaluate(() => document.scrollingElement!.scrollTop);
  const stood = await scrolled();
  await page.mouse.move(...mid);
  await page.waitForTimeout(350);
  await page.mouse.wheel(0, -400);
  await expect.poll(wide).toBeLessThan(whole * 0.7);
  const near = (await doc.locator(".disc").boundingBox())!;
  expect(near.width).toBeGreaterThan(spot.width * 1.4);
  expect(Math.abs(near.x + near.width / 2 - mid[0])).toBeLessThan(3);
  expect(Math.abs(near.y + near.height / 2 - mid[1])).toBeLessThan(3);
  expect(await scrolled()).toBe(stood);
  await page.mouse.wheel(0, 2000);
  await expect.poll(wide).toBe(whole);
  expect(await scrolled()).toBe(stood);
  await page.evaluate(() => scrollBy(0, -200));
  const up = await scrolled();
  await page.mouse.wheel(0, 100);
  await expect.poll(scrolled).toBeGreaterThan(up);
  await page.evaluate((to) => scrollTo(0, to), stood);
  const rested = await map.getAttribute("viewBox");
  // A press that only closed a menu leaves nothing held: the map doesn't follow the pointer
  await page.locator(".topbar [aria-label='Switch project']").click();
  await page.mouse.move(room.x + 12, room.y + 12);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator(".menu")).toHaveCount(0);
  await page.mouse.move(room.x + 90, room.y + 60, { steps: 4 });
  await expect(map).toHaveAttribute("viewBox", rested!);
  // The button lies over a doc dragged into its corner
  const corner = (await page.locator(".ma-back").boundingBox())!;
  const held = (await doc.locator(".disc").boundingBox())!;
  await page.mouse.move(held.x + held.width / 2, held.y + held.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + 8, corner.y + 8, { steps: 6 });
  await page.mouse.up();
  await page.locator(".ma-back").click();
  await expect(doc).toHaveAttribute("transform", own!);
  await expect(map).toHaveAttribute("viewBox", view!);
  await expect(page.locator(".ma-back")).toHaveCount(0);
  await doc.locator(".disc").click();
  await expect(page).toHaveURL(/#docs\?.*doc=/);
});

test("the atlas: a doc dropped somewhere is there after a reload, until Unpin", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#docs");
  const doc = page.locator(".atlas-stage .g-node").last();
  await page.waitForTimeout(600);
  const box = (await doc.locator(".disc").boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator(".atlas-unpin")).toHaveText(/1/);
  await page.reload();
  await expect(page.locator(".atlas-unpin")).toHaveText(/1/);
  await page.locator(".atlas-unpin").click();
  await page.reload();
  await expect(page.locator(".atlas-stage .g-node").first()).toBeVisible();
  await expect(page.locator(".atlas-unpin")).toHaveCount(0);
});

test("the recorder: off at first, turned on in the settings; what was done is in its file, by names from the app's code, and none of the repo's names, paths or typed words are", async ({
  page,
}) => {
  await quayPrs(page);
  const { origin, headers } = server();
  const state = async () =>
    (await (
      await page.request.get(`${origin}/api/record`, { headers })
    ).json()) as { on: boolean; path: string; bytes: number };
  expect(await state()).toMatchObject({ on: false, bytes: 0 });
  await openQuay(page, "#overview");
  // Off: nothing leaves the page for it
  const sent: string[] = [];
  page.on(
    "request",
    (r) =>
      r.method() === "POST" &&
      r.url().includes("/api/record") &&
      sent.push(r.url())
  );
  await page.keyboard.press("s");
  await page.keyboard.press("p");
  const row = page.locator(".srow", { hasText: "Record how I use treefy" });
  await expect(row).toContainText("nothing is sent");
  const { path } = await state();
  await expect(row.locator(".rec-path")).toHaveText(path);
  expect(sent).toEqual([]);
  await row.locator("[role=switch]").click();
  await expect(row.locator("[role=switch]")).toHaveAttribute(
    "aria-checked",
    "true"
  );
  await page.keyboard.press("Escape");
  // A round of the app over names that tell: a change, its trees, a menu left, a search, a note, Diff, a page error
  await page.locator(".ix-main", { hasText: "quay-web #5" }).click();
  await page.locator(".grp.press").nth(1).click();
  await page.keyboard.press("s");
  await page.locator("[aria-label='Switch the change under review']").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await page.locator(".palette input").fill("prs: sam bells");
  await expect(page.locator(".palette .pi")).toHaveCount(1);
  await page.keyboard.press("Enter");
  // Searches that find nothing, though the box still offers a row: a command that holds their letters, a branch for a PR, a number
  for (const nothing of ["sworn", "prs: bell-na", "9999"]) {
    await page.keyboard.press("Control+k");
    await page.locator(".palette input").fill(nothing);
    await expect(page.locator(".palette .pi").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".palette")).toHaveCount(0);
  }
  await page.keyboard.press("4");
  await page.locator(".chg[data-hunk] .ch").first().click();
  await expect(page.locator(".chg.sel")).toBeVisible();
  await page.waitForTimeout(100);
  await page.keyboard.press("t");
  await expect(page.locator(".dockc textarea")).toBeFocused();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("f");
  await page.locator(".nkind.must-fix").click();
  await page.locator(".dockc textarea").fill("Ring the harbor master");
  await give(page, "paste", 200);
  await page.locator(".dockc textarea").press("Enter");
  // Its own: another test's note to the agent may be in the session too
  const note = page.locator(".dnote", { hasText: "Ring the harbor master" });
  await expect(note).toHaveCount(1);
  await note.getByRole("button", { name: "Delete" }).click();
  await page.locator(".dockh").first().click();
  await page.keyboard.press("Escape");
  // What the review came to: a file checked and unchecked, a verdict given and taken back
  // By the card's own check: Space goes on to the next card once this one is marked; the session's window may be over it
  const own = page.locator(".chg[data-hunk] .ch .ck").first();
  await own.dispatchEvent("click");
  await expect(own).toHaveAttribute("aria-pressed", "true");
  await own.dispatchEvent("click");
  await expect(own).toHaveAttribute("aria-pressed", "false");
  for (let k = 0; k < 2; k++) {
    await page.keyboard.press("r");
    await page.waitForTimeout(200);
    if (await page.locator(".scrim").count()) {
      await page.keyboard.press("Escape");
    }
  }
  await page.evaluate(() =>
    reportError(
      new TypeError("no berth for wt/quiet-bells in quay-api/src/bells.ts")
    )
  );
  await page.goBack();
  await expect
    .poll(
      async () => ((await state()).bytes ? readFileSync(path, "utf-8") : ""),
      { timeout: 15_000 }
    )
    .toContain('"history"');
  expect(statSync(path).mode & 0o777).toBe(0o600);
  const lines = readFileSync(path, "utf-8")
    .trimEnd()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
  const of = (t: string) => lines.filter((l) => l.t === t);
  expect(new Set(lines.map((l) => l.s)).size).toBe(1);
  expect(of("page").map((l) => l.page)).toEqual(
    expect.arrayContaining(["overview", "review", "diff"])
  );
  expect(of("press").map((l) => l.what)).toEqual(
    expect.arrayContaining(["ix-main", "grp", "ch"])
  );
  expect(of("key").map((l) => l.what)).toEqual(
    expect.arrayContaining(["down", "box", "diff", "note"])
  );
  expect(of("menu")).toMatchObject([{ what: "change", picked: false }]);
  expect(of("search")).toMatchObject([
    { where: "prs", chars: 9, found: 1, picked: true, rank: 0 },
    { where: "all", chars: 5, found: 0, picked: false },
    { where: "prs", chars: 7, found: 0, picked: false },
    { where: "pr", chars: 4, found: 0, picked: false },
  ]);
  expect(of("history")).toMatchObject([{ way: "back" }]);
  expect(of("error")).toMatchObject([{ name: "TypeError" }]);
  expect(of("time").every((l) => Number(l.ms) > 0)).toBe(true);
  // What the review came to, each with the change's id, one for them all
  const change = of("open").find((l) => l.kind === "change")?.change;
  expect(change).toMatch(/^[a-z0-9]{12}$/);
  expect(of("size")).toEqual([
    expect.objectContaining({ change, files: expect.any(Number) }),
  ]);
  expect(of("note")).toMatchObject([
    { change, kind: "must-fix", on: "lines", images: 1 },
  ]);
  expect(of("check")).toMatchObject([
    { change, on: true, by: "change", n: 1 },
    { change, on: false, by: "change", n: 1 },
  ]);
  expect(of("verdict")).toMatchObject([
    { change, to: "approved" },
    { change, to: "none" },
  ]);
  expect(of("time").some((l) => l.page === "diff" && l.change === change)).toBe(
    true
  );
  // Opened again another day, in another load of the page, it has the same id
  await page.reload();
  await page.keyboard.press("7");
  const again = () =>
    readFileSync(path, "utf-8")
      .trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((l) => l.s !== lines[0]!.s && l.kind === "change");
  await expect.poll(again, { timeout: 10_000 }).not.toEqual([]);
  expect(again()[0]).toMatchObject({ change });
  // Nothing of theirs: no name, path, title, author or typed word, whole or in part; its ids say nothing
  const said = JSON.stringify(
    lines.map(({ s: _, id: _id, change: _change, ...l }) => l)
  ).toLowerCase();
  for (const word of [
    "quay",
    "bell",
    "berth",
    "quiet",
    "wt/",
    "tide",
    "sam",
    "robin",
    "Lee",
    "docs",
    "src",
    ".ts",
    ".md",
    "harbor",
    "Ring",
    "between",
  ]) {
    expect([word, said.includes(word.toLowerCase())]).toEqual([word, false]);
  }
  // Deleted from the settings, and off again: gone, and nothing more is written
  await page.keyboard.press("Escape");
  await page.keyboard.press("F2");
  await page
    .locator(".srow", { hasText: "What was recorded" })
    .locator("button")
    .click();
  await row.locator("[role=switch]").click();
  await expect(row.locator("[role=switch]")).toHaveAttribute(
    "aria-checked",
    "false"
  );
  await page.request.delete(`${origin}/api/record`, {
    headers: { ...headers, "content-type": "application/json" },
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("1");
  await page.waitForTimeout(4500);
  expect(await state()).toMatchObject({ on: false, bytes: 0 });
});

/** The review of a long file's one change, as if you had read an earlier version of it: its card offers what moved since. */
async function readBefore(page: Page) {
  const line = (n: number, by = `+ ${n}`) =>
    `export const step${n} = (n: number) => n ${by};`;
  await page.route(/\/api\/marks\?/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: {
            [`commit:${process.env.TREEFY_E2E_LONG}`]: {
              marks: ["c:src/steps.ts:old"],
              marked: {
                "c:src/steps.ts:old": {
                  rev: "old",
                  at: "2026-11-30T10:00:00Z",
                  file: "src/steps.ts",
                  lines: [
                    ...[197, 198, 199].map((n) => ` ${line(n)}`),
                    `-${line(200)}`,
                    `+${line(200, "* 9")}`,
                    ...[201, 202, 203].map((n) => ` ${line(n)}`),
                  ],
                },
              },
            },
          },
        })
      : route.continue()
  );
}

test.describe("the minimap's sizes (round 19)", () => {
  for (const width of [1440, 390]) {
    test(`${width}px: at each size, the toggle of what moved since your review and the code stay clear of the strip`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await readBefore(page);
      for (const [size, wide] of Object.entries({
        s: 8,
        m: 14,
        l: 22,
        xl: 32,
      })) {
        await open(
          page,
          `#diff?entry=commit%3A${process.env.TREEFY_E2E_LONG}`,
          "dark",
          undefined,
          undefined,
          true,
          { lines: "whole", minimapSize: size }
        );
        await page
          .locator(".sincetoggle button", { hasText: "Whole" })
          .click({ timeout: 5000 });
        await page.locator(".minimap.on").waitFor();
        await page.waitForTimeout(300);
        const at = await page.evaluate(() => {
          const of = (s: string) =>
            document.querySelector(s)!.getBoundingClientRect();
          return {
            strip: of(".minimap .mm").width,
            left: of(".minimap .mmview").left,
            toggle: of(".sincetoggle").right,
            code: of(".minimap ~ .cscroll").right,
            // The chips of the nodes that name the card's code, over its lines: never under the switch
            under: [...document.querySelectorAll(".chg .cx .chip")].filter(
              (c) => {
                const [a, b] = [c.getBoundingClientRect(), of(".sincetoggle")];
                return a.right > b.left && a.bottom > b.top && a.top < b.bottom;
              }
            ).length,
          };
        });
        expect(at.under).toBe(0);
        expect(at.strip).toBe(wide);
        expect(at.toggle).toBeLessThanOrEqual(at.left - 4);
        expect(at.code).toBeLessThanOrEqual(at.left);
        expect(await overflow(page)).toEqual([]);
      }
    });
  }

  test("picked in Settings, every strip takes it at once, its drawing with it; a press on the widest lands where it points", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, `#diff?entry=commit%3A${process.env.TREEFY_E2E_LONG}`);
    const strip = page.locator(".minimap.on .mm");
    await strip.waitFor();
    await page.keyboard.press("KeyP");
    await page
      .locator(".srow", { hasText: "Minimap size" })
      .getByRole("button", { name: "XL", exact: true })
      .click();
    await page.keyboard.press("Escape");
    await expect
      .poll(() =>
        strip.evaluate((c: HTMLCanvasElement) => [c.width, c.clientWidth])
      )
      .toEqual([32, 32]);
    const box = (await strip.boundingBox())!;
    await page.mouse.click(box.x + 28, box.y + box.height * 0.9);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const r = document.querySelector(".chgpane")!.getBoundingClientRect();
          return Number(
            document
              .elementFromPoint(r.left + 300, r.top + r.height / 2)
              ?.closest(".cl")
              ?.querySelector(".ln")?.textContent
          );
        })
      )
      .toBeGreaterThan(340);
  });
});

test.describe("your agent's words stay inside the window (round 19)", () => {
  /** What's open, on screen, and whether it scrolls inside. */
  const popped = (page: Page) =>
    page.evaluate(() => {
      const el = document.querySelector(".cpop:popover-open")!;
      const r = el.getBoundingClientRect();
      return {
        in:
          r.top >= 0 &&
          r.left >= 0 &&
          r.bottom <= innerHeight &&
          r.right <= innerWidth,
        more: el.scrollHeight > el.clientHeight + 1,
      };
    });
  for (const [width, height, scale] of [
    [1440, 900, 1],
    [1440, 420, 1],
    [1440, 700, 1.25],
    [390, 620, 1],
  ] as const) {
    test(`${width} by ${height} at ${scale * 100}%: a long one opened at the pane's top, its middle and its foot, scrolled within`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await open(page, views.diff, "dark", undefined, undefined, true, {
        lines: "whole",
        scale,
      });
      const mark = page.locator(".lcall > .call").first();
      await mark.waitFor();
      await mark.evaluate((el) => {
        el.nextElementSibling!.querySelector(".cpop-c > div")!.append(
          "Steep it again, and mind the clock. ".repeat(60)
        );
      });
      for (const part of [0.05, 0.5, 0.95]) {
        await mark.evaluate((el, part) => {
          const p = el.closest(".pane")!;
          const r = p.getBoundingClientRect();
          p.scrollTop +=
            (el.getBoundingClientRect().top - (r.top + r.height * part)) /
            (Number(getComputedStyle(document.documentElement).zoom) || 1);
        }, part);
        await page.waitForTimeout(150);
        await mark.evaluate((el: HTMLElement) => el.click());
        await page.waitForTimeout(250);
        const at = await popped(page);
        expect(at.in, `at ${part}`).toBe(true);
        if (height < 500) {
          expect(at.more, `at ${part}`).toBe(true);
          const pane = page.locator(".chgpane");
          const was = await pane.evaluate((p) => p.scrollTop);
          await page.keyboard.press("Shift+KeyS");
          await expect
            .poll(() =>
              page.evaluate(
                () => document.querySelector(".cpop:popover-open")!.scrollTop
              )
            )
            .toBeGreaterThan(20);
          expect(await pane.evaluate((p) => p.scrollTop)).toBe(was);
        }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
      }
    });
  }
});

test.describe("the tree motions, everywhere (round 19)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const [name, hash, line] of [
    ["Diff", views.diff, ".diffpanes > .sideline"],
    ["the Wizard", views.wizard, ".wizard > .sideline"],
    ["Files", views.files, ".split2 > .sideline"],
    ["Overview", views.overview, ".grid-2 > .sideline"],
    ["the PRs", views.prs, ".atlas-wrap > .sideline"],
    ["Docs", views.docs, ".atlas-wrap > .sideline"],
  ] as const) {
    test(`${name}: Shift and ← moves its line left, Shift and → right, that one alone; kept as the page opens again`, async ({
      page,
    }) => {
      await open(page, hash);
      await page.locator(line).waitFor({ state: "attached" });
      const all = () =>
        page.evaluate(() =>
          [...document.querySelectorAll(".sideline")].map(
            (x) => x.getBoundingClientRect().left
          )
        );
      const x = () =>
        page.locator(line).evaluate((el) => el.getBoundingClientRect().left);
      const [at, others] = [await x(), await all()];
      await page.keyboard.press("Shift+ArrowLeft");
      await expect.poll(x).toBeLessThan(at - 20);
      expect(
        (await all()).filter((v, i) => Math.abs(v - others[i]!) > 1)
      ).toHaveLength(1);
      await page.keyboard.press("Shift+ArrowRight");
      await expect.poll(async () => Math.abs((await x()) - at)).toBeLessThan(2);
      await page.keyboard.press("Shift+ArrowLeft");
      const left = await x();
      await page.reload();
      await page.locator(line).waitFor({ state: "attached" });
      await expect
        .poll(async () => Math.abs((await x()) - left))
        .toBeLessThan(2);
    });
  }

  test("Files' outline, once pressed: W and S walk it, Shift and ← moves its own line; A goes back to the files, whose line it is again", async ({
    page,
  }) => {
    await open(page, views.files.replace("brew.ts", "timer.ts"));
    const wide = (s: string) =>
      page.locator(s).evaluate((el) => el.getBoundingClientRect().width);
    const [side, tree] = [await wide(".vside"), await wide(".split2 > .side")];
    await page.locator(".vside .ol-b").first().click();
    await page.keyboard.press("Shift+ArrowLeft");
    await expect.poll(() => wide(".vside")).toBeGreaterThan(side + 20);
    expect(await wide(".split2 > .side")).toBe(tree);
    await page.keyboard.press("KeyS");
    await expect(page.locator(".vside .ol-b").nth(1)).toBeFocused();
    await page.keyboard.press("KeyA");
    await expect(page.locator(".split2 .xtree [data-path]:focus")).toHaveCount(
      1
    );
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(() => wide(".split2 > .side")).toBeGreaterThan(tree + 20);
  });

  test("Review's map: W and S down its rows, A and D along one, Enter goes to the changes; its PR view's files the same", async ({
    page,
  }) => {
    const steep = views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm");
    await open(page, `${steep}&mode=map`);
    await page.locator(".mtable2").waitFor();
    await page.keyboard.press("KeyS");
    await page.keyboard.press("KeyS");
    await expect(page.locator(".mtable2 .mpill:focus")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(page.locator(".panes4 .chg.sel")).toBeVisible();
    await open(page, `${steep}&mode=pr`);
    await page.locator(".prb-files").waitFor();
    await page.keyboard.press("KeyS");
    await page.keyboard.press("KeyS");
    await expect(page.locator(".prb-files button").nth(1)).toBeFocused();
    await page.keyboard.press("KeyD");
    await expect(page.locator(".diffpanes")).toBeVisible();
  });

  test("Shift and W or S scroll what ↑ and ↓ do, wherever the keys are: Review's changes from its tree, Diff, a dialog", async ({
    page,
  }) => {
    // How far a key scrolls, once the browser says the scroll ended: a busy machine draws it late
    const step = async (key: string, pane: string) => {
      const from = page.locator(pane);
      const was = await from.evaluate((p) => p.scrollTop);
      const ended = from.evaluate(
        (p) =>
          new Promise<number>((done) => {
            const end = () => done(p.scrollTop);
            p.addEventListener("scrollend", end, { once: true });
            setTimeout(end, 10_000);
          })
      );
      await page.keyboard.press(key);
      return (await ended) - was;
    };
    await open(page, views.review);
    // The keys on the tree
    await page.keyboard.press("KeyA");
    for (const pane of [".chgpane", ".diffpanes > .chgpane"]) {
      // Landed at its first change, its files read
      await page.waitForLoadState("networkidle");
      const y = () => page.locator(pane).evaluate((p) => p.scrollTop);
      await expect
        .poll(async () => {
          const was = await y();
          await page.waitForTimeout(400);
          return (await y()) - was;
        })
        .toBe(0);
      expect(await step("Shift+KeyS", pane)).toBe(64);
      expect(await step("ArrowDown", pane)).toBe(64);
      expect(await step("Shift+KeyW", pane)).toBe(-64);
      expect(await step("ArrowUp", pane)).toBe(-64);
      await open(page, `#diff?entry=commit%3A${process.env.TREEFY_E2E_LONG}`);
    }
    await page.keyboard.press("KeyP");
    await page.locator(".modal.settings").waitFor();
    // Out of its search, on to its first row
    await page.keyboard.press("ArrowDown");
    const down = await step("Shift+KeyS", ".modal.settings .sbody2");
    expect(down).toBeGreaterThan(0);
    expect(await step("ArrowDown", ".modal.settings .sbody2")).toBe(down);
  });
});

test.describe("matches lit in the frame you pick them (round 19)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const lit = (page: Page) =>
    page.evaluate(() => CSS.highlights.get("sel-all")?.size ?? 0);
  /** Where a word of code stands on screen. */
  const wordOn = (page: Page, word: string) =>
    page.evaluate((word) => {
      for (const src of document.querySelectorAll(".cl .src")) {
        const walk = document.createTreeWalker(src, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          const i = t.textContent!.indexOf(word);
          if (i !== -1) {
            const r = new Range();
            r.setStart(t, i);
            r.setEnd(t, i + word.length);
            const b = r.getBoundingClientRect();
            if (b.top > 250 && b.bottom < innerHeight - 50) {
              return { x: b.left, y: b.top + b.height / 2, w: b.width };
            }
          }
        }
      }
      throw new Error(`no ${word} on screen`);
    }, word);

  test("a press on a word lights its other places, whole words alone; one past a line's end, or elsewhere, lights none", async ({
    page,
  }) => {
    await open(page, views.diff);
    const at = await wordOn(page, "notify");
    await page.mouse.click(at.x + at.w / 2, at.y);
    await expect.poll(() => lit(page)).toBeGreaterThan(1);
    const words = await page.evaluate(() =>
      [...CSS.highlights.get("sel-all")!].map(String)
    );
    expect(new Set(words)).toEqual(new Set(["notify"]));
    await page.mouse.click(at.x + 700, at.y);
    await expect.poll(() => lit(page)).toBe(0);
    await page.mouse.click(at.x + at.w / 2, at.y);
    await expect.poll(() => lit(page)).toBeGreaterThan(1);
    await page.locator(".dbar .dfacts").click();
    await expect.poll(() => lit(page)).toBe(0);
  });

  test("a 7,000-line card: lit as you drag, never a frame behind; every line a scroll brings is lit as it shows, the picked one far gone", async ({
    page,
  }) => {
    await open(page, LONG_CARD, "dark", undefined, undefined, false);
    await page.waitForTimeout(1000);
    const at = await wordOn(page, "schema");
    // After each frame: what's selected, and what's lit
    await page.evaluate(() => {
      const w = window as unknown as { seen: [string, string, number][] };
      w.seen = [];
      const frame = () => {
        setTimeout(() => {
          const h = CSS.highlights.get("sel-all");
          w.seen.push([
            String(getSelection()),
            String([...(h ?? [])][0] ?? ""),
            h?.size ?? 0,
          ]);
        }, 0);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await page.mouse.move(at.x + 1, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + at.w - 1, at.y, { steps: 24 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const seen = await page.evaluate(
      () => (window as unknown as { seen: [string, string, number][] }).seen
    );
    const late = seen.filter(
      ([sel, h]) => (sel.length > 1 ? sel : "") !== h.toString()
    );
    expect(seen.filter(([sel]) => sel.length > 1).length).toBeGreaterThan(3);
    expect(late.length).toBeLessThanOrEqual(1);
    // Down the card, a screen at a time: each line in sight that holds it is lit, in the frame it shows
    const dark = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          const pane = document.querySelector<HTMLElement>(".chgpane")!;
          let missed = 0;
          let n = 0;
          const step = () => {
            pane.scrollTop += 700;
            requestAnimationFrame(() =>
              setTimeout(() => {
                const on = new Set(
                  [...CSS.highlights.get("sel-all")!].map((r) =>
                    (r as Range).startContainer.parentElement!.closest(".src")
                  )
                );
                for (const src of document.querySelectorAll(".cl .src")) {
                  const r = src.getBoundingClientRect();
                  missed +=
                    r.bottom > 0 &&
                    r.top < innerHeight &&
                    src.textContent!.includes("schema") &&
                    !on.has(src)
                      ? 1
                      : 0;
                }
                if (++n < 40) {
                  step();
                } else {
                  done(missed);
                }
              }, 0)
            );
          };
          step();
        })
    );
    expect(dark).toBe(0);
  });
});

test("unchecking is silent till the setting has it ring: two knocks falling; a check rings as before", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The notes the page strikes, by their pitch, on the browser's own sound
  await page.addInitScript(() => {
    const struck: number[] = [];
    Object.assign(globalThis, { struck });
    const real = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function createOscillator() {
      const o = real.call(this);
      const start = o.start.bind(o);
      o.start = (at) => {
        struck.push(Math.round(o.frequency.value));
        start(at);
      };
      return o;
    };
  });
  const struck = () =>
    page.evaluate(() =>
      (globalThis as unknown as { struck: number[] }).struck.splice(0)
    );
  for (const unsound of [false, true]) {
    await open(page, views.diff, "dark", undefined, undefined, true, {
      unsound,
    });
    const ck = page.locator(".chg > .ch .ck").first();
    await ck.click();
    await expect.poll(struck).toContain(1319);
    await ck.click();
    await page.waitForTimeout(200);
    const fell = await struck();
    if (unsound) {
      expect(fell).toEqual(expect.arrayContaining([880, 587]));
      expect(fell).not.toContain(440);
    } else {
      expect(fell).toEqual([]);
    }
  }
});

test.describe("Check all turns into Uncheck all, to start again (round 19)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const steep =
    "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&node=0";
  for (const [name, hash, bar] of [
    ["Diff", views.diff, ".dbar"],
    ["Review", steep, ".chgpane > .phead"],
    ["the Wizard", views.wizard, ".wprog"],
  ] as const) {
    test(`${name}: with the noise hidden too, all of it unmarked as one step undo takes back`, async ({
      page,
    }) => {
      await open(page, hash);
      if (name === "Review") {
        await page
          .locator(bar)
          .getByRole("button", { name: "All", exact: true })
          .click();
      }
      const all = page.locator(bar).locator(".ckall");
      const marks = () =>
        page.evaluate(
          () =>
            document.querySelectorAll(".chg.done, .wi.done, .chg .ck.done")
              .length
        );
      // Marks are kept by change: what the test before left marked, its page closed before the last was saved, unmarked first
      await expect(all).toBeVisible();
      if ((await all.getAttribute("aria-label")) === "Uncheck all") {
        await all.click();
      }
      await expect(all).toHaveAttribute("aria-label", "Check all");
      // It turns at once, all it may do done; the must-read left for its own check: checked one by one till all is
      await all.click();
      await expect(all).toHaveAttribute("aria-label", "Uncheck all");
      for (const c of await page.locator(".chg.todo > .ch .ck").all()) {
        await c.click();
      }
      if (name === "the Wizard") {
        for (const c of await page
          .locator(".wli:has(.wi:not(.done)) .wck")
          .all()) {
          await c.click();
        }
      }
      await expect(all).toHaveAttribute("aria-label", "Uncheck all");
      if (name !== "the Wizard") {
        // Reviewed hidden: nothing listed, and still all of it
        await page.keyboard.press("Shift+KeyF");
        await page
          .locator(".menu .mi", { hasText: /reviewed/i })
          .first()
          .click();
        await page.keyboard.press("Escape");
        await expect(all).toHaveAttribute("aria-label", "Uncheck all");
      }
      const done = await marks();
      await all.click();
      await expect(all).toHaveAttribute("aria-label", "Check all");
      expect(await page.locator(".chg.done, .wi.done").count()).toBe(0);
      await page.keyboard.press("Control+KeyZ");
      await expect(all).toHaveAttribute("aria-label", "Uncheck all");
      await expect.poll(marks).toBe(done);
      if (name === "the Wizard") {
        // Taken back from another page too: the steps read with nothing to mark among them
        await all.click();
        await expect(all).toHaveAttribute("aria-label", "Check all");
        await page.keyboard.press("Digit2");
        await expect(page.locator(".chgpane")).toBeVisible();
        await page.keyboard.press("Digit3");
        await expect(all).toHaveAttribute("aria-label", "Check all");
        await page.keyboard.press("Control+KeyZ");
        await expect(all).toHaveAttribute("aria-label", "Uncheck all");
        await expect.poll(marks).toBe(done);
      }
      if (name === "Diff") {
        // Its key does what it says: Backspace twice, with nothing listed
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Backspace");
        await expect(all).toHaveAttribute("aria-label", "Check all");
        return;
      }
      // As it was, for the tests after it
      await all.click();
    });
  }
});

/** The project open, by the switcher's name for it. */
const projectOpen = (page: Page) =>
  page.locator(".topbar .switch .label").first();
/** Switches to a project served, as the switcher does. */
async function switchTo(page: Page, project: string) {
  await page.locator(".topbar [aria-label='Switch project']").click();
  await page.locator(`[data-project="${project}"] > .pj-row > .mi`).click();
  await expect(projectOpen(page)).toHaveText(project);
}

test.describe("each step back is in the project it was taken in", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("back over a switch opens the project left, at its change, and forward the other; a tab reloaded stays in its own, whatever another opened last", async ({
    page,
  }) => {
    await serveHarbor(page);
    // The change open, by its switcher's name for it
    const change = page.locator(".topbar .switch .label").nth(1);
    await open(page, views.diff);
    await expect(change).toHaveText("wt/steep-alarm");
    await expect(page.locator(".chgpane")).toBeVisible();
    await switchTo(page, "harbor-api");
    await page.goBack();
    await expect(projectOpen(page)).toHaveText("tea-timer");
    await expect(change).toHaveText("wt/steep-alarm");
    await expect(page.locator(".chgpane")).toBeVisible();
    await page.goForward();
    await expect(projectOpen(page)).toHaveText("harbor-api");
    await expect(page.locator(".hero h1")).toHaveText("harbor-api");
    await page.goBack();
    await expect(change).toHaveText("wt/steep-alarm");
    await expect(page.locator(".chgpane")).toBeVisible();
    // Another tab opened harbor-api since
    await page.evaluate(() =>
      localStorage.setItem("treefy:project", JSON.stringify("harbor-api"))
    );
    await page.reload();
    await expect(projectOpen(page)).toHaveText("tea-timer");
    await expect(change).toHaveText("wt/steep-alarm");
    await expect(page.locator(".chgpane")).toBeVisible();
  });

  test("a link's project is the one open after a reload, though it came before the repos were listed", async ({
    page,
  }) => {
    await serveHarbor(page);
    await open(page, "#overview", "dark", "tea-timer");
    let lists = 0;
    await page.route(/\/api\/projects$/, (route) =>
      ++lists === 1 ? undefined : route.continue()
    );
    await page.goto(`${server().origin}/?project=harbor-api#overview`);
    await expect.poll(() => lists).toBe(1);
    await page.reload();
    await expect(projectOpen(page)).toHaveText("harbor-api");
  });

  test("back to a project no longer served: Overview of the one open, saying so, and the step before it still there", async ({
    page,
  }) => {
    await serveHarbor(page);
    await open(page, "#files", "dark", "tea-timer");
    await switchTo(page, "harbor-web");
    await page.keyboard.press("Digit7");
    await switchTo(page, "tea-timer");
    await page.locator(".topbar [aria-label='Switch project']").click();
    await page.getByRole("button", { name: "Disconnect harbor-web" }).click();
    await expect(page.locator('[data-project="harbor-web"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.goBack();
    await expect(page.locator(".toast")).toHaveText(
      "harbor-web is no longer connected"
    );
    await expect(projectOpen(page)).toHaveText("tea-timer");
    await expect(page.locator(".hero h1")).toHaveText("tea-timer");
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/#files/);
    await expect(projectOpen(page)).toHaveText("tea-timer");
  });
});

test("a repo opened from Overview's cards opens with none of the change open here: Review then has its own (ADR-119)", async ({
  page,
}) => {
  await serveHarbor(page);
  await open(page, "#overview?entry=branch%3Amain", "dark", "harbor-api");
  await page.locator(".ov-row", { hasText: "teapot" }).click();
  await expect(projectOpen(page)).toHaveText("teapot");
  await expect(page).toHaveURL(/#overview$/);
});

test("a peek reads its file as it is now, not as it was first read: lines come over a definition since, and the line lit is still its own", async ({
  page,
}) => {
  // The sample's own checkout, put back after: the tests before it are done with it
  const teas = join(process.env.TREEFY_E2E_TEAPOT!, "../tea-timer/src/teas.ts");
  const was = readFileSync(teas, "utf-8");
  const lit = async () => {
    await page
      .locator(".vbody .fl .src", { hasText: "teaOf(name)" })
      .evaluate((src) => {
        const walk = document.createTreeWalker(src, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          const at = (t as Text).data.indexOf("teaOf");
          if (at !== -1) {
            getSelection()!.setBaseAndExtent(t, at, t, at + 5);
          }
        }
      });
    await page.keyboard.press("F12");
    return page.locator(".pk-l.hit").first();
  };
  await open(page, "#files?file=src%2Fbrew.ts");
  await expect(await lit()).toHaveText(/^15export function teaOf/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".pk")).toHaveCount(0);
  try {
    writeFileSync(teas, `${"// a tea to come\n".repeat(20)}${was}`);
    await expect(await lit()).toHaveText(/^35export function teaOf/);
  } finally {
    writeFileSync(teas, was);
  }
});

test.describe("words picked in code offer to go into the session once, and never in Esc's way", () => {
  const pick = async (page: Page) => {
    await open(page, "#files?file=src%2Fbrew.ts");
    const word = page.locator(".vbody .fl .src span", { hasText: /^teaOf$/ });
    await word.last().dblclick();
    await expect(page.locator(".mpop")).toBeVisible();
  };

  test("F12 on the word, let go once its definition is there: the offer goes, and one Esc closes the peek", async ({
    page,
  }) => {
    await pick(page);
    await page.keyboard.down("F12");
    await expect(page.locator(".pk-l.hit").first()).toBeVisible();
    await page.waitForTimeout(150);
    await page.keyboard.up("F12");
    await page.waitForTimeout(100);
    await expect(page.locator(".mpop")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".pk")).toHaveCount(0, { timeout: 1000 });
  });

  test("Esc puts the offer away, and it stays away until other words are picked", async ({
    page,
  }) => {
    await pick(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    await expect(page.locator(".mpop")).toHaveCount(0);
    // Any other key let go leaves it away; other words picked bring it back
    await page.keyboard.press("Control");
    await page.waitForTimeout(100);
    await expect(page.locator(".mpop")).toHaveCount(0);
    await page
      .locator(".vbody .fl .src span", { hasText: /^brew$/ })
      .first()
      .dblclick();
    await expect(page.locator(".mpop")).toBeVisible();
  });
});

test.describe("the session keeps the words you type", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a sent note edited keeps its new words over a fold, until it's sent or let go", async ({
    page,
  }) => {
    await open(page, "#overview");
    await page.keyboard.press("KeyT");
    const field = page.getByRole("textbox", { name: "Your note" });
    await field.fill("Steep it longer");
    await field.press("Enter");
    const note = page.locator(".dnote", { hasText: "Steep it longer" });
    await note.getByRole("button", { name: "Edit the note" }).click();
    await field.fill("Steep it longer, four minutes");
    await page.keyboard.press("F4");
    await expect(page.locator(".dock")).toHaveCount(0);
    await page.keyboard.press("F4");
    await expect(page.locator(".dedit")).toBeVisible();
    await expect(field).toHaveValue("Steep it longer, four minutes");
    // Let go, and edited again: the note's own words, none of the edit let go
    await page.locator(".dedit").getByRole("button").click();
    await expect(field).toHaveValue("");
    await note.getByRole("button", { name: "Edit the note" }).click();
    await expect(field).toHaveValue("Steep it longer");
    await page.locator(".dedit").getByRole("button").click();
  });

  test("words typed while a note is saved stay in the field, the next note's", async ({
    page,
  }) => {
    await open(page, "#overview");
    await page.keyboard.press("KeyT");
    const field = page.getByRole("textbox", { name: "Your note" });
    let save = () => {};
    const held = new Promise<void>((done) => (save = done));
    await page.route("**/api/notes?*", async (route) => {
      if (route.request().method() === "POST") {
        await held;
      }
      await route.continue();
    });
    await field.fill("Warm the pot first");
    await field.press("Enter");
    await field.fill("And the cups");
    save();
    await expect(
      page.locator(".dnote", { hasText: "Warm the pot first" })
    ).toBeVisible();
    await expect(field).toHaveValue("And the cups");
    await field.press("Enter");
    await expect(
      page.locator(".dnote", { hasText: "And the cups" })
    ).toBeVisible();
    await expect(field).toHaveValue("");
    // Folded as it's saved, it's still sent: opened again, the field is empty
    await field.fill("Then pour");
    await field.press("Enter");
    await page.keyboard.press("F4");
    await expect(page.locator(".dock")).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.keyboard.press("F4");
    await expect(
      page.locator(".dnote", { hasText: "Then pour" })
    ).toBeVisible();
    await expect(field).toHaveValue("");
  });

  test("a fix being suggested keeps its words over a fold", async ({
    page,
  }) => {
    await open(page, "#files?file=src%2Fteas.ts");
    // Begun in place, gone on with in the window
    await page.locator(".vbody .fl .ln").nth(2).click();
    await expect(page.locator(".notebox")).toBeVisible();
    await page.keyboard.press("F4");
    await page.getByRole("button", { name: "Suggest a fix…" }).click();
    const fix = page.getByRole("textbox", {
      name: "The lines as they should read",
    });
    await fix.fill("  /** Seconds to steep, at most. */");
    await page.keyboard.press("F4");
    await expect(page.locator(".dock")).toHaveCount(0);
    await page.keyboard.press("F4");
    await expect(fix).toHaveValue("  /** Seconds to steep, at most. */");
    await page.locator(".dchip button").click();
  });
});

test.describe("the keys stay where they were", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the box, a menu or a dialog closed by Esc gives the focus back to the row it was on", async ({
    page,
  }) => {
    await open(page, "#overview");
    const rows = page.locator(".ix-main, .entries .entry");
    await expect(rows.nth(2)).toBeVisible();
    await page.keyboard.press("KeyS");
    await page.keyboard.press("KeyS");
    await expect(rows.nth(1)).toBeFocused();
    await page.keyboard.press("Slash");
    await expect(page.locator(".palette input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(rows.nth(1)).toBeFocused();
    await page.keyboard.press("KeyS");
    await expect(rows.nth(2)).toBeFocused();
    // A menu, its item focused: back on what opened it
    const project = page.locator(".topbar .switch").first();
    await project.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".menu")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.locator(".menu .mi").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".menu")).toHaveCount(0);
    await expect(project).toBeFocused();
  });

  test("Tab goes round inside a dialog, never to the page under it", async ({
    page,
  }) => {
    await open(page, "#overview");
    await page.locator(".topbar [aria-label='Switch project']").click();
    await page.getByRole("button", { name: "GitHub link…" }).click();
    const link = page.getByRole("textbox", { name: "A GitHub repo's link" });
    await expect(link).toBeFocused();
    const cancel = page.getByRole("button", { name: "Cancel" });
    const connect = page.getByRole("button", { name: "Connect", exact: true });
    for (const next of [cancel, connect, link]) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
    await page.keyboard.press("Shift+Tab");
    await expect(connect).toBeFocused();
  });

  test("the box says to a screen reader which row is picked; a menu's button says what it opens, and whether it's open", async ({
    page,
  }) => {
    await open(page, "#overview");
    await page.keyboard.press("Slash");
    const box = page.getByRole("combobox", { name: "Search" });
    await expect(box).toBeFocused();
    await page.keyboard.press("ArrowDown");
    const row = await box.getAttribute("aria-activedescendant");
    await expect(page.locator(`[id="${row}"]`)).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await page.keyboard.press("Escape");
    const project = page
      .getByRole("group", { name: "Switch project" })
      .getByRole("button", { name: "tea-timer" })
      .first();
    await expect(project).toHaveAttribute("aria-expanded", "false");
    await project.click();
    await expect(project).toHaveAttribute("aria-expanded", "true");
  });
});

test("the last project disconnected, as when treefy started in no repo: the page asks for one to connect, never for one with no name", async ({
  page,
}) => {
  // The server these run on started in tea-timer, which stays: it answers as one started in no repo, with tea-timer alone connected
  await page.route("**/api/version", (route) =>
    route.fulfill({ json: { version: "0" } })
  );
  await page.route("**/api/projects", (route) =>
    route.fulfill({ json: ["tea-timer"] })
  );
  await page.route("**/api/projects?name=tea-timer", (route) =>
    route.fulfill({ status: 204 })
  );
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  await open(page, "#overview", "dark", "tea-timer");
  await page.locator(".topbar [aria-label='Switch project']").click();
  await page.getByRole("button", { name: "Disconnect tea-timer" }).click();
  await expect(
    page.getByRole("heading", { name: "Connect a repo to review" })
  ).toBeVisible();
  await page.waitForTimeout(300);
  await expect(
    page.getByRole("heading", { name: "Connect a repo to review" })
  ).toBeVisible();
  expect(asked.filter((url) => url.includes("undefined"))).toEqual([]);
});

test("a project picked in the box leaves its recents as they were: the box lists the projects already", async ({
  page,
}) => {
  await serveHarbor(page);
  await open(page, "#overview", "dark", "tea-timer");
  const recent = page.locator(".palette .pg").first();
  const pick = async (typed: string) => {
    await page.keyboard.press("Slash");
    await page.locator(".palette input").fill(typed);
    await expect(page.locator(".palette .pi").first()).toContainText(
      typed.replace("projects: ", "")
    );
    await page.keyboard.press("Enter");
    await expect(page.locator(".palette")).toHaveCount(0);
  };
  await pick("Brewing a cup");
  const kept = () =>
    page.evaluate(() => localStorage.getItem("treefy:recent:tea-timer"));
  const was = await kept();
  await pick("projects: harbor-web");
  await expect(projectOpen(page)).toHaveText("harbor-web");
  expect(await kept()).toBe(was);
  await pick("projects: tea-timer");
  await expect(projectOpen(page)).toHaveText("tea-timer");
  await page.keyboard.press("Slash");
  await expect(recent).toHaveText("Recent");
});

test("on a drawn tree's page, which holds no dialog, the keys that open one open none behind it", async ({
  page,
}) => {
  await open(page, "#overview");
  await page.evaluate(() => (location.hash = "#draw"));
  await page.locator(".drawpaste").blur();
  for (const key of ["F1", "F2", "F3", "KeyP", "KeyT", "Slash"]) {
    await page.keyboard.press(key);
  }
  await page.getByRole("button", { name: "treefy, home" }).click();
  await expect(page.locator(".hero h1")).toBeVisible();
  await expect(page.locator(".scrim, .dock")).toHaveCount(0);
});

test("on Diff the box says what its key does there: the page's own find, as on Review; the code search has no key", async ({
  page,
}) => {
  await open(page, views.diff);
  await page.keyboard.press("Control+Shift+KeyP");
  const row = (words: string) =>
    page.locator(".palette .pi", { hasText: words });
  await expect(row("Search the code").locator("kbd")).toHaveCount(0);
  await expect(row("Find in this review").locator("kbd")).toHaveText([
    "Ctrl",
    "F",
  ]);
  await row("Find in this review").click();
  await expect(page.locator(".fd-q")).toBeFocused();
});

test.describe("the session, when it can't and when it's folded", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a new session the server refuses says so, the one open kept", async ({
    page,
  }) => {
    const thrown: string[] = [];
    page.on("pageerror", (e) => thrown.push(e.message));
    await open(page, "#overview");
    await page.keyboard.press("KeyT");
    await page.route("**/api/sessions/active?*", (route) =>
      route.fulfill({ json: { error: "the disk is full" }, status: 500 })
    );
    await page.getByRole("button", { name: "Start a new session" }).click();
    await expect(page.locator(".toast")).toHaveText(
      "The session wasn't opened: the disk is full"
    );
    await page.keyboard.press("Alt+KeyT");
    await expect(page.locator(".toast")).toHaveText(
      "The session wasn't opened: the disk is full"
    );
    expect(thrown).toEqual([]);
  });

  test("an image dropped on the window with the session folded starts a note there, never opened in the app's place", async ({
    page,
  }) => {
    await open(page, "#overview");
    const drop = (type: string) =>
      page.evaluate((type) => {
        const png = Uint8Array.from(
          atob(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
          ),
          (c) => c.charCodeAt(0)
        );
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(
          new File([png], "cup.png", { type: "image/png" })
        );
        const e = new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        });
        document.querySelector("main")!.dispatchEvent(e);
        return e.defaultPrevented;
      }, type);
    expect(await drop("dragover")).toBe(true);
    expect(await drop("drop")).toBe(true);
    await expect(page.locator(".notebox .nimg img")).toHaveCount(1);
    await expect(page.locator(".dock")).toHaveCount(0);
    await page.getByRole("button", { name: "Take image 1 out" }).click();
  });
});

test.describe("Files beside a review: what the review says of a file, on the side that is so", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the lines a branch changed are marked on its file, never on the working tree's copy of it", async ({
    page,
  }) => {
    const at = "#files?entry=branch%3Awt%2Fsteep-alarm&file=src%2Fnotify.ts";
    const marks = page.locator(".fl.changed");
    await open(page, `${at}&side=head&line=1`);
    await expect(marks.first()).toBeVisible();
    await open(page, `${at}&line=1`);
    await expect(page.locator(".vhead")).toContainText("working tree");
    await expect(page.locator(".fl").first()).toBeVisible();
    await expect(marks).toHaveCount(0);
  });

  test("the search by nodes reads each side's own lines: a hit after the change stays under its node, wherever you searched before", async ({
    page,
  }) => {
    // The branch puts eight lines over the symbol the node names
    const over = (url: string) => (url.includes("side=head") ? 8 : 0);
    const code = "export function steep() {\n  return pour();\n}\n";
    await page.route(/\/api\/file\?.*timer\.ts/, (route) =>
      route.fulfill({
        contentType: "text/plain",
        body: `${"// tea\n".repeat(over(route.request().url()))}${code}`,
      })
    );
    await page.route(/\/api\/grep\?/, (route) =>
      route.fulfill({
        json: {
          hits: [
            {
              path: "src/timer.ts",
              line: 2 + over(route.request().url()),
              text: "  return pour();",
            },
          ],
          cut: false,
        },
      })
    );
    await open(page, "#files?entry=branch%3Awt%2Fsteep-alarm&find=pour");
    const group = page.locator(".sx-gh");
    await page.locator(".sx-sum button", { hasText: "Nodes" }).click();
    await expect(group).toContainText("steep");
    await page.locator(".sx-q button", { hasText: "After" }).click();
    await expect(page.locator(".sx-h .ln")).toHaveText("10");
    await expect(group).toContainText("steep");
  });

  test("a hit before the change, in a file it moved, opens the file as it was there", async ({
    page,
  }) => {
    await page.route(/\/api\/grep\?/, (route) =>
      route.fulfill({
        json: {
          hits: [{ path: "docs/guide.md", line: 2, text: "Step 2: pour" }],
          cut: false,
        },
      })
    );
    await open(
      page,
      `#files?entry=commit%3A${process.env.TREEFY_E2E_MOVED}&find=pour`
    );
    await page.locator(".sx-q button", { hasText: "Before" }).click();
    await page.locator(".sx-h").first().click();
    await expect(page.locator(".vhead")).toContainText("before the change");
    await expect(page.locator(".fl.target .src")).toContainText("Step 2: pour");
  });
});

test("a node's name on the map is a button to the keys and a screen reader: Enter opens it in its flow", async ({
  page,
}) => {
  await open(
    page,
    "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&mode=map"
  );
  const name = page
    .locator(".mtable2")
    .getByRole("button", { name: /pick the tea|steep/ })
    .and(page.locator(".grp"))
    .first();
  // Tab goes from the flow's title to its first node's name
  const tab = async () => {
    await page.locator(".mtable2 .mdoc button").first().focus();
    await page.keyboard.press("Tab");
    await expect(name).toBeFocused();
  };
  await tab();
  // S goes on from its row, as from a number's
  await page.keyboard.press("KeyS");
  const row = (at: string) =>
    page.evaluate(
      (at) =>
        [...document.querySelectorAll(".mtable2 tbody tr")].findIndex((r) =>
          r.querySelector(at)
        ),
      at
    );
  expect(await row(":focus")).toBeGreaterThan(await row(".grp"));
  await tab();
  await page.keyboard.press("Enter");
  await expect(page.locator(".flowpane .grp.sel")).toHaveCount(1);
  await expect(page.locator(".map")).toHaveCount(0);
});

test("with less motion asked for, a doc's section picked is there at once, not scrolled to", async ({
  page,
}) => {
  const parts = Array.from({ length: 12 }, (_, i) => `part ${i}`);
  await page.route(/\/api\/file\?.*brew\.md/, (route) =>
    route.fulfill({
      contentType: "text/plain",
      body: `# A cup\n\n\`\`\`tree\nA cup\n${parts.map((p, i) => `${i === 11 ? "└──" : "├──"} ${p}\n`).join("")}\`\`\`\n${parts.map((p) => `\n## ${p}\n\n${"Pour slowly over the leaves. ".repeat(80)}\n`).join("")}`,
    })
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, views.docs);
  await page.locator(".rail .li", { hasText: "part 9" }).waitFor();
  const tops = await page.evaluate(async () => {
    const pane = document.querySelector(".docpanel")!;
    const pick = [...document.querySelectorAll<HTMLElement>(".rail .li")];
    pick.find((x) => x.textContent === "part 9")!.click();
    const seen = new Set<number>();
    for (let i = 0; i < 30; i++) {
      await new Promise((done) => requestAnimationFrame(done));
      seen.add(pane.scrollTop);
    }
    return [...seen];
  });
  expect(tops).toHaveLength(1);
  expect(tops[0]).toBeGreaterThan(500);
});

/**
 * The page's changes told by the test in the server's place, and one file's text answered with what `says` holds, each read of it
 * counted.
 */
async function told(page: Page, path: string, says: string) {
  const file = { says, reads: 0 };
  await page.addInitScript(() => {
    class Told {
      onmessage?: (e: { data: string }) => void;
      constructor() {
        addEventListener("told", () => {
          const project = JSON.parse(localStorage.getItem("treefy:project")!);
          this.onmessage?.({ data: JSON.stringify({ project }) });
        });
      }
    }
    Object.assign(window, { EventSource: Told });
  });
  await page.route(
    (url) =>
      url.pathname === "/api/file" && url.searchParams.get("path") === path,
    (route) => {
      file.reads++;
      return route.fulfill({ contentType: "text/plain", body: file.says });
    }
  );
  return {
    file,
    /** A change told, and what it reads and draws given its time: the reads it made of the file, and the changes in what `el` holds. */
    async tell(el: string) {
      const was = file.reads;
      const drawn = await page.evaluate(async (el) => {
        let n = 0;
        const seen = new MutationObserver((ms) => {
          // Words written over with the same words are no change
          n += ms.filter(
            (m) => m.type === "childList" || m.oldValue !== m.target.nodeValue
          ).length;
        });
        seen.observe(document.querySelector(el)!, {
          childList: true,
          subtree: true,
          characterData: true,
          characterDataOldValue: true,
        });
        dispatchEvent(new Event("told"));
        await new Promise((done) => setTimeout(done, 700));
        seen.disconnect();
        return n;
      }, el);
      return { reads: file.reads - was, drawn };
    },
  };
}

test.describe("what a view reads itself follows the files as the server tells a change", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Review: the code a node names is the branch's now, read once a change, and drawn again only when it says something else", async ({
    page,
  }) => {
    const teas = (line: string) =>
      `${line}export function teaOf(name: string) {\n  return name;\n}\n`;
    const { file, tell } = await told(page, "src/teas.ts", teas(""));
    await open(
      page,
      "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&node=0.0"
    );
    const first = page.locator(".named-code .ln").first();
    await expect(first).toHaveText("1");
    // Its colors in, which draw it once more
    await page.locator(".named-code .src [style]").first().waitFor();
    await page.waitForTimeout(500);
    expect(await tell(".named-code")).toEqual({ reads: 1, drawn: 0 });
    file.says = teas("// Every tea we have\n\n");
    expect((await tell(".named-code")).reads).toBe(1);
    await expect(first).toHaveText("3");
  });

  test("Files: the file open is the one on disk now, blame too, where you scrolled it, and an unchanged one is left as drawn", async ({
    page,
  }) => {
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => `export const cup${i} = ${i};\n`);
    const { file, tell } = await told(page, "src/cups.ts", rows(400).join(""));
    let blames = 0;
    await page.route(/\/api\/blame\?/, (route) => {
      blames++;
      const lines = file.says.trimEnd().split("\n");
      return route.fulfill({
        json: {
          commits: {
            c1: { short: "c1", author: "Robin Ash", date: "", subject: "cups" },
          },
          lines: lines.map((text, i) => ({ rev: "c1", from: i + 1, text })),
        },
      });
    });
    await open(page, "#files?file=src%2Fcups.ts&line=5");
    const line = (n: number) => page.locator(`.fl[data-line="${n}"] .src`);
    await expect(line(5)).toHaveText("export const cup4 = 4;");
    await page.keyboard.press("KeyB");
    await expect(page.locator(".fl.blamed").first()).toBeVisible();
    // Read down from the line asked for
    const top = () => page.locator(".vbody").evaluate((el) => el.scrollTop);
    await page.locator(".vbody").evaluate((el) => (el.scrollTop = 3000));
    await page.waitForTimeout(1000);
    const [was, asked] = [await top(), blames];
    expect(was).toBe(3000);
    expect(await tell(".flist")).toEqual({ reads: 1, drawn: 0 });
    expect([await top(), blames]).toEqual([was, asked]);
    // Written far below: the lines in view stay, and what the view says of the file is the file's now
    file.says = [...rows(399), "export const last = true;\n"].join("");
    expect((await tell(".vbody")).reads).toBe(1);
    expect([await top(), blames]).toEqual([was, asked + 1]);
    await expect(page.locator(".fl.blamed").first()).toBeVisible();
    await page.locator(".vbody").evaluate((el) => (el.scrollTop = 1e6));
    await expect(line(400)).toHaveText("export const last = true;");
  });

  for (const [name, view, tree] of [
    ["Docs' panel", "#docs?doc=", ".docpanel .ftree"],
    [
      "Review's flow the change leaves alone",
      `#review?entry=commit%3A${"$LONG"}&doc=`,
      ".flowpane .ftree",
    ],
  ] as const) {
    test(`${name}: the doc read is the one named, a slow answer for the one before dropped, and follows the disk`, async ({
      page,
    }) => {
      const at = view.replace("$LONG", process.env.TREEFY_E2E_LONG!);
      const doc = (more: string) =>
        `# A cup\n\n\`\`\`tree\nA cup\n└── pour${more}\n\`\`\`\n`;
      const { file, tell } = await told(page, "docs/brew.md", doc(""));
      let late = () => {};
      const held = new Promise<void>((done) => (late = done));
      let answered = 0;
      await page.route(/\/api\/file\?.*notify\.md/, async (route) => {
        await held;
        // One the page's reload let go of has no one to answer
        await route
          .fulfill({ contentType: "text/plain", body: doc(" for the bell") })
          .catch(() => {});
        answered++;
      });
      await open(page, `${at}docs%2Fnotify.md`);
      await page.evaluate((h) => (location.hash = h), `${at}docs%2Fbrew.md`);
      const nodes = page.locator(tree);
      await expect(nodes).toContainText("pour");
      late();
      await expect.poll(() => answered).toBeGreaterThan(0);
      await page.waitForTimeout(300);
      await expect(nodes).not.toContainText("for the bell");
      expect(await tell(tree)).toEqual({ reads: 1, drawn: 0 });
      file.says = doc(" slowly");
      expect((await tell(tree)).reads).toBe(1);
      await expect(nodes).toContainText("pour slowly");
    });
  }
});

test("a file of thousands of symbols draws only the outline's rows near its view: the symbol the view is in lit and in sight wherever you jump, and S walks on past what was drawn", async ({
  page,
}) => {
  await open(
    page,
    `#files?entry=commit%3A${process.env.TREEFY_E2E_SHELVES}&file=src%2Fshelves.ts&side=head&line=12000`
  );
  const lit = page.locator(".ol-r.on");
  await expect(lit).toBeInViewport();
  const [few, name] = [
    await page.locator(".ol-r").count(),
    await lit.textContent(),
  ];
  expect(few).toBeLessThan(200);
  // Each says its place among those beside it, as the rest aren't there to be counted
  await expect(page.locator('.ol-r[aria-level="1"]').first()).toHaveAttribute(
    "aria-setsize",
    "400"
  );
  // Back to the top, and the first symbol there
  await page.locator(".vbody").evaluate((el) => (el.scrollTop = 0));
  await expect(lit).not.toHaveText(name);
  await expect(lit).toBeInViewport();
  await page.locator(".ol-b").first().click();
  for (let i = 0; i < few + 20; i++) {
    await page.keyboard.press("KeyS");
  }
  await expect(page.locator(".ol-b:focus")).toBeInViewport();
});

test("a window that isn't in front holds its endless motions still, and goes on with them once it is; a spinner turns all the while (ADR-150)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#docs?entry=branch%3Awt%2Fsteep-alarm");
  await page.evaluate(() => {
    const busy = document.createElement("i");
    busy.style.animation = "spin 1s linear infinite";
    document.body.append(busy);
  });
  /** The endless motions that move, by name. */
  const moving = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === "running" &&
            a.effect?.getTiming().iterations === Infinity
        )
        .map((a) => (a as CSSAnimation).animationName)
        .sort()
    );
  // As the window manager gives the focus to a game, and back
  const turn = (front: boolean) =>
    page.evaluate((on) => {
      document.hasFocus = () => on;
      dispatchEvent(new Event(on ? "focus" : "blur"));
    }, front);
  await turn(true);
  await expect.poll(moving).toContain("flow");
  await turn(false);
  await expect.poll(moving).toEqual(["spin"]);
  await turn(true);
  await expect.poll(moving).toContain("flow");
});

test("Diff of 150 files reads the ones near the view, and colors those a jump lands on (ADR-150)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const read = new Set<string>();
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.pathname === "/api/file") {
      read.add(url.searchParams.get("path")!);
    }
  });
  await open(
    page,
    `#diff?entry=commit%3A${process.env.TREEFY_E2E_MANY}`,
    "dark",
    undefined,
    undefined,
    false,
    { lines: "around" }
  );
  const colored = (which: "first" | "last") =>
    page.locator(".chgpane .chg")[which]().locator(".src span[style]").first();
  await expect(colored("first")).toBeVisible();
  await page.waitForTimeout(500);
  expect(read.size).toBeGreaterThan(0);
  expect(read.size).toBeLessThan(20);
  await page
    .locator(".chgpane")
    .evaluate((pane) => pane.scrollTo({ top: pane.scrollHeight }));
  await expect(colored("last")).toBeVisible();
  expect(read.size).toBeLessThan(40);
});
