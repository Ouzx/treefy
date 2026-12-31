import {
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { dropFile, saveTaskLine } from "../shared/notes";
import { arrange } from "../shared/tasks";
import { drawn, open, overflow, rests, still } from "./open";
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

      test("Help: a review's keys and marks, then every key, fit their dialog", async ({
        page,
      }) => {
        await open(page, views.review, theme);
        await page.keyboard.press("F1");
        // It opens in its search, where → turns the tabs while it's empty
        await expect(
          page.getByRole("searchbox", { name: "Search the help" })
        ).toBeFocused();
        for (const tab of ["Start", "Keys"]) {
          await expect(
            page.locator(".modal .dtabs [aria-selected=true]")
          ).toHaveText(tab);
          const fits = await page.evaluate(() => {
            const mb = document.querySelector(".modal .mb")!;
            return mb.scrollWidth <= mb.clientWidth + 1;
          });
          expect(fits, tab).toBe(true);
          await expect(page).toHaveScreenshot(
            `help-${tab.toLowerCase()}-${width}-${theme}.png`
          );
          await page.keyboard.press("ArrowRight");
        }
      });

      test("Settings: every section in sight and a press away, one's rows a card under its name, in a dialog that keeps its size", async ({
        page,
      }) => {
        await open(page, views.overview, theme);
        await page.keyboard.press("KeyP");
        const dialog = page.locator(".modal.settings");
        await expect(dialog.locator("h4").first()).toBeVisible();
        await page.waitForTimeout(300);
        await expect(page).toHaveScreenshot(`settings-${width}-${theme}.png`);
        const tall = (await dialog.boundingBox())!.height;
        const tabs = dialog.getByRole("tab");
        await expect(tabs).toHaveCount(9);
        for (const tab of await tabs.all()) {
          await expect(tab).toBeInViewport({ ratio: 1 });
          await tab.click();
          await expect(dialog.locator(".sbody2 h4").first()).toHaveText(
            (await tab.textContent())!
          );
          expect((await dialog.boundingBox())!.height).toBe(tall);
          expect(
            await dialog
              .locator(".sbody2")
              .evaluate((el) => el.scrollWidth - el.clientWidth)
          ).toBeLessThanOrEqual(0);
          // What a setting does has a column to wrap in, however wide its control
          for (const hint of await dialog.locator(".srow .sh2").all()) {
            const { width, height } = (await hint.boundingBox())!;
            expect(height < 30 ? Infinity : width).toBeGreaterThanOrEqual(130);
          }
        }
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

  test("takes the theme's colors as Settings switches it, not only when first drawn", async ({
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
    await page.keyboard.press("KeyP");
    await page
      .locator(".srow", { hasText: "Theme" })
      .getByRole("button", { name: "Light" })
      .click();
    await expect.poll(drawn).not.toBe(dark);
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
      const strip = page.locator(".chgpane .chg .minimap.on canvas");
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
  const STRIP = '.chg[data-hunk^="src/meta/snapshot.json"] .minimap.on canvas';
  const foot = (page: Page) =>
    page.evaluate((s) => {
      const c = document.querySelector(s)!;
      const z = Number(getComputedStyle(document.documentElement).zoom) || 1;
      return (innerHeight - c.getBoundingClientRect().bottom) / z;
    }, STRIP);
  /** Scrolls the pane so the long card's top is `y` px over its own, or, from its foot, its end as far over the pane's. */
  const stand = (page: Page, y: number, end = false) =>
    page.locator(".chgpane").evaluate(
      (p, { y, end }) => {
        const z = Number(getComputedStyle(document.documentElement).zoom) || 1;
        const [a, b] = [
          p.querySelector('.chg[data-hunk^="src/meta/snapshot.json"]')!,
          p,
        ].map((el) => el.getBoundingClientRect());
        p.scrollTop += (end ? a!.bottom - b!.bottom : a!.top - b!.top) / z + y;
      },
      { y, end }
    );

  for (const size of [1, 1.2]) {
    test(`at ${size * 100}%: at the pane's foot, the card's top in sight or its header held, in zen and while it slides`, async ({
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
      await page.locator(STRIP).waitFor();
      // The card's top in sight under what's over it, its header held, and far down it
      for (const top of [-200, 5000, 30_000]) {
        await stand(page, top);
        // Settled: as the page opens, the card still grows as its file is read and colored, and its strip is placed again
        await expect
          .poll(async () => Math.abs((await foot(page)) - 4), {
            message: `at ${top}`,
            timeout: 3000,
          })
          .toBeLessThan(1);
      }
      // Zen by its key, then back: each frame of the slide, then settled. In v0.34.0 the foot went
      // 101 px down at each turn, 13 px past the window's. Each frame read as it is painted, after every frame callback and the
      // layout: by a resize observer on a speck resized each frame. One frame at most in which the page's own slide has no time yet,
      // or one further along than the time since it started, is the browser's, as it hands the slide's start from the compositor to
      // the page: there the page reads where its layout puts it, its motion not applied, and the strip's own can't be read in step
      const slide = async () => {
        await page.evaluate((strip) => {
          const w = window as unknown as { feet: number[] };
          w.feet = [];
          (w as unknown as { log: string[] }).log = [];
          const root = document.documentElement;
          const c = document.querySelector(strip)!;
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
          root.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "z",
              code: "KeyZ",
              altKey: true,
              bubbles: true,
            })
          );
          read();
        }, STRIP);
        await page.waitForTimeout(700);
        const feet = await page.evaluate(
          () => (window as unknown as { feet: number[] }).feet
        );
        const log = await page.evaluate(
          () => (window as unknown as { log: string[] }).log
        );
        if (
          Math.max(
            ...feet.filter((x) => !Number.isNaN(x)).map((x) => Math.abs(x - 4))
          ) >= 2 ||
          feet.some(Number.isNaN)
        ) {
          console.log("BAD", log.join(" "));
        }
        const read = feet.filter((x) => !Number.isNaN(x));
        expect(read.length).toBeGreaterThan(5);
        expect(feet.length - read.length).toBeLessThan(2);
        expect(
          Math.max(...read.map((x) => Math.abs(x - 4))),
          feet.map((x) => Math.round(x)).join(" ")
        ).toBeLessThan(2);
        expect(Math.abs((await foot(page)) - 4)).toBeLessThan(1);
      };
      await page.waitForTimeout(400);
      await slide();
      await slide();
      // At the card's end, it goes up with the end, its foot 4 px over it; there once its last lines are drawn
      await stand(page, 0, true);
      await page.waitForTimeout(200);
      await stand(page, 0, true);
      await page.waitForTimeout(200);
      const end = await page.evaluate(() => {
        const card = document.querySelector(
          '.chg[data-hunk^="src/meta/snapshot.json"]'
        )!;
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
    await page.getByRole("tab", { name: "Code" }).click();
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
  /** Alt held, the wheel turned: one notch, or a trackpad's stream of small steps, told in the page, where no busy machine parts them. */
  const turn = async (page: Page, dy: number, steps = 1) => {
    await page.keyboard.down("Alt");
    await (steps === 1
      ? page.mouse.wheel(0, dy)
      : page.locator(".chgpane").evaluate(
          (el, [dy, steps]) => {
            for (let i = 0; i < steps!; i++) {
              el.dispatchEvent(
                new WheelEvent("wheel", {
                  altKey: true,
                  bubbles: true,
                  cancelable: true,
                  deltaY: dy,
                })
              );
            }
          },
          [dy, steps]
        ));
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

test.describe("Diff's header at a phone's width (round 15)", () => {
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
      const title = page.locator(".chead .chn-here > b");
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

  test("a key right behind another acts on the card that one picked", async ({
    page,
  }) => {
    await open(page, views.diff);
    const cards = page.locator(".chgpane .chg");
    await expect(cards.nth(1)).toBeVisible();
    await page.keyboard.press("KeyS");
    await expect(cards.nth(0)).toHaveClass(/sel/);
    // Both in one task: no paint, and no effect after one, between them
    const press = (codes: string[]) =>
      page.evaluate((all) => {
        for (const code of all) {
          document.body.dispatchEvent(
            new KeyboardEvent("keydown", {
              bubbles: true,
              cancelable: true,
              code,
              key: code === "Space" ? " " : code.slice(3).toLowerCase(),
            })
          );
        }
      }, codes);
    await press(["KeyS"]);
    await press(["KeyS"]);
    await expect(cards.nth(2)).toHaveClass(/sel/);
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

test.describe("a change's header: one low row, its place in the stack its name (ADR-159)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const steep = views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm");

  test("its base, it, and what's stacked on it; one count, and nothing else to press but what's checked at once and the filter; never a second row", async ({
    page,
  }) => {
    for (const [view, width] of [
      ["review", 1440],
      ["diff", 1440],
      ["review", 390],
      ["diff", 390],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, steep.replace("#review", `#${view}`));
      const head = page.locator(".chead");
      await expect(head.locator("h1")).toContainText("wt/steep-alarm");
      await expect(head.locator(".progress")).toHaveCount(1);
      await expect(head.getByRole("button", { name: "Check all" })).toHaveText(
        "Check all"
      );
      expect((await head.boundingBox())!.height).toBe(40);
      for (const gone of [".seg", ".rounds", "a[href]"]) {
        await expect(head.locator(gone), gone).toHaveCount(0);
      }
      expect(await overflow(page)).toEqual([]);
      if (width < 900) {
        // The rest of its stack behind how many there are
        await expect(head.locator(".chn-base")).toBeHidden();
        await head.getByRole("button", { name: "+1" }).click();
        await head.locator(".menu .mi", { hasText: "wt/big" }).click();
      } else {
        await expect(head.locator(".chn-base")).toHaveText("main");
        await expect(
          head.locator(".chn-s").filter({ visible: true })
        ).toHaveText(["wt/big"]);
        await head.getByRole("button", { name: "wt/big" }).click();
      }
      await expect(head.locator("h1")).toContainText("wt/big");
      await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Fbig/);
    }
  });

  test("a PR's title in place of its branch, which follows it", async ({
    page,
  }) => {
    await fakePrs(page, {
      "wt/steep-alarm": {
        number: 12,
        state: "open",
        title: "A reminder a minute before",
      },
    });
    await open(page, steep);
    const head = page.locator(".chead");
    await expect(head.locator("h1")).toHaveText(
      "#12A reminder a minute beforewt/steep-alarm"
    );
    await expect(head.locator("h1")).toHaveAttribute(
      "title",
      "A reminder a minute before\nwt/steep-alarm → main"
    );
  });

  test("the keys whose control went do nothing: no panel, no other view, no other page", async ({
    page,
  }) => {
    await open(page, steep);
    await page.locator(".onerow.sel").waitFor();
    const at = () =>
      page.evaluate(() => [
        location.hash,
        document.querySelectorAll("main *").length,
      ]);
    // Once its code has its colors
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    const was = await at();
    for (const key of [
      "KeyN",
      "KeyX",
      "KeyZ",
      "Shift+KeyZ",
      "Shift+KeyE",
      "KeyQ",
      "KeyE",
      "PageUp",
      "PageDown",
    ]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(60);
      expect(await at(), key).toEqual(was);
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
    // Its colors, coming late, put other text in the picked one's place, and what's lit stays as for a line scrolled away
    await drawn(page, ".chgpane");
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

test.describe("the PR's message, in the page's corner (ADR-159)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const steep = views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm");

  test("shut at first; its handle, Shift and P or the box opens it: Markdown, its trees drawn as trees, what one names read under it", async ({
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
    await expect(page.locator(".chead h1")).toContainText("#12");
    const said = page.locator(".rmsg");
    const button = page.getByRole("button", { name: "Read the message" });
    await expect(button).toBeVisible();
    // Over nothing: no card, no minimap, no scrollbar
    const over = await button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const pane = document.querySelector(".chgpane")!;
      return {
        cards: [...document.querySelectorAll(".chg, .minimap")]
          .map((x) => x.getBoundingClientRect())
          .filter((c) => c.width && c.right > r.left).length,
        bar: pane.getBoundingClientRect().right - 11 - r.right,
      };
    });
    expect(over.cards).toBe(0);
    expect(over.bar).toBeGreaterThanOrEqual(0);
    await expect(said).toHaveCount(0);
    await button.click();
    await expect(said.locator("h2", { hasText: "Why" })).toBeVisible();
    await expect(said.locator("strong")).toHaveText("a minute");
    const tree = said.locator(".treecard .ftree");
    await expect(tree).toBeVisible();
    // What it names opens right there, the page where it was; Esc puts it away
    const hash = await page.evaluate(() => location.hash);
    await tree.locator(".grp", { hasText: "a minute before" }).click();
    await tree.locator(".s-chip[data-is=code]").click();
    await expect(page.locator(".pk")).toContainText("SOON");
    await page.keyboard.press("Escape");
    await expect(page.locator(".pk")).toHaveCount(0);
    expect(await page.evaluate(() => location.hash)).toBe(hash);
    await page.keyboard.press("Shift+KeyP");
    await expect(said).toHaveCount(0);
    await page.keyboard.press("Control+Shift+KeyP");
    await page.keyboard.type("PR:");
    await expect(page.locator(".palette .pi.on .pl")).toHaveText(/^PR: /);
    await page.keyboard.press("Enter");
    await expect(said).toBeVisible();
  });

  test("read far down the change, it opens over what you read by its key, the box or a note's place, as often as it's asked for, and never on another page", async ({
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
      route.fulfill({
        json: { body: "A reminder **a minute** before the tea is ready.\n" },
      })
    );
    await page.setViewportSize({ width: 1440, height: 600 });
    await open(page, steep, "dark", undefined, undefined, false, {});
    await expect(page.locator(".chead h1")).toContainText("#12");
    const said = page.locator(".rmsg");
    const down = async () => {
      const r = (await page.locator(".chgpane").boundingBox())!;
      await page.mouse.move(r.x + 400, r.y + 200);
      for (let i = 0; i < 4; i++) {
        await page.mouse.wheel(0, 120);
        await page.waitForTimeout(60);
      }
    };
    await down();
    const at = () => page.locator(".chgpane").evaluate((el) => el.scrollTop);
    const was = await at();
    await page.keyboard.press("Shift+KeyP");
    await expect(said).toBeInViewport({ ratio: 0.9 });
    expect(await at()).toBe(was);
    // A note on its words, then folded away
    await said.locator("strong").dblclick();
    await expect(page.locator(".mpop")).toBeVisible();
    await page.keyboard.press("KeyF");
    await page.keyboard.type("Why one?");
    await page.keyboard.press("Enter");
    await expect(page.locator(".notebox")).toHaveCount(0);
    await page.keyboard.press("Shift+KeyP");
    await expect(said).toHaveCount(0);
    for (const how of ["the box", "the box again", "its note"]) {
      await down();
      if (how === "its note") {
        await page.keyboard.press("KeyT");
        await page.locator(".dnote .anchor").last().click();
      } else {
        await page.keyboard.press("Control+Shift+KeyP");
        await page.keyboard.type("PR:");
        await expect(page.locator(".palette .pi.on .pl")).toHaveText(/^PR: /);
        await page.keyboard.press("Enter");
      }
      await expect(said, how).toBeInViewport({ ratio: 0.9 });
      await expect(page).toHaveURL(/#review\?/);
      // The pointer on its way elsewhere leaves it there to read
      await page.mouse.move(900, 500);
      await page.waitForTimeout(500);
      await expect(said, how).toBeInViewport({ ratio: 0.9 });
      await page.keyboard.press("Shift+KeyP");
      await expect(said, how).toHaveCount(0);
    }
  });

  test("a change with no PR has no message, and no handle for one", async ({
    page,
  }) => {
    await open(page, steep);
    await expect(page.locator(".chead h1")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Read the message" })
    ).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: a description treefy wrote shows its author's words alone, GitHub's small set of HTML drawn, the rest as text (round 13)`, async ({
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
      const prd = page.locator(".rmsg .prd-body");
      await expect(prd).toContainText("Steeping now rings a minute early");
      await expect(prd).toContainText("Made with a tea timer.");
      // treefy's own sections and the tree of links under Changed files say what the page itself does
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
      await page.waitForTimeout(400);
      await expect(page).toHaveScreenshot(`pr-body-1440-${theme}.png`);
    });
  }
});

test.describe("Diff with a PR: its message in the corner Review has (ADR-166)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const WHY =
    "## Why\n\nA reminder **a minute** before the tea is ready, by `src/timer.ts#SOON`.\n\n```tree\nBrewing\n└── a minute before → src/timer.ts#SOON\n```\n\n```diff\n Ringing\n-├── a bell\n+├── a sand timer\n └── the cup is ready\n```\n";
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

  test("Approve and Request changes are icons alone, each named; Shift and G or the box opens its PR on GitHub", async ({
    page,
  }) => {
    await withPr(page);
    await open(page, views.diff);
    const bar = page.locator(".chead");
    for (const name of ["Approve", "Request changes"]) {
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
    await page.keyboard.press("Shift+KeyG");
    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-opened", "https://example.com/12");
    await page.evaluate(() => delete document.body.dataset.opened);
    await page.keyboard.press("Control+Shift+KeyP");
    await page.keyboard.type("GitHub");
    await page.locator(".palette .pi", { hasText: "GitHub" }).first().click();
    await expect(body).toHaveAttribute("data-opened", "https://example.com/12");
  });

  test("the title is said once, the first change heads the page, and the message is shut till its handle, its key or the box opens it, over no card", async ({
    page,
  }) => {
    await withPr(page);
    await open(page, views.diff);
    await expect(page.locator(".chead h1")).toContainText("#12");
    await expect(
      page.locator(".review").getByText("A reminder a minute before")
    ).toHaveCount(1);
    const said = page.locator(".rmsg");
    await expect(said).toHaveCount(0);
    const button = page.getByRole("button", { name: "Read the message" });
    const over = await button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [...document.querySelectorAll(".chg, .filespane .xr, .minimap")]
        .map((x) => x.getBoundingClientRect())
        .filter(
          (c) =>
            c.width &&
            c.right > r.left &&
            c.left < r.right &&
            c.bottom > r.top &&
            c.top < r.bottom
        ).length;
    });
    expect(over).toBe(0);
    await button.click();
    await expect(said.locator("h2", { hasText: "Why" })).toBeVisible();
    // A diff tree's lines are what the PR adds and removes, never their signs as text (round 19)
    await expect(said.locator(".treecard .gl.add")).toContainText(
      "a sand timer"
    );
    await expect(said.locator(".treecard .gl.del")).toContainText("a bell");
    await page.keyboard.press("Shift+KeyP");
    await expect(said).toHaveCount(0);
    await page.keyboard.press("Control+Shift+KeyP");
    await page.keyboard.type("PR:");
    await page.keyboard.press("Enter");
    await expect(said).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(said).toHaveCount(0);
  });

  test("a node's code in the message opens in place, and Esc gives the page back as it was", async ({
    page,
  }) => {
    await withPr(page);
    await open(page, views.diff);
    const pane = page.locator(".chgpane");
    await pane.evaluate((p) => (p.scrollTop = 60));
    await page.keyboard.press("Shift+KeyP");
    const at = page.url();
    await page.locator(".rmsg .s-chip[data-is=code]").first().click();
    await expect(page.locator(".pk-h")).toContainText("src/timer.ts");
    await expect(page.locator(".pk-l").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".pk")).toHaveCount(0);
    await expect(page.locator(".rmsg")).toBeVisible();
    expect(page.url()).toBe(at);
    expect(await pane.evaluate((p) => p.scrollTop)).toBe(60);
  });

  test("a branch with no PR has no message", async ({ page }) => {
    await open(page, views.diff);
    await expect(page.locator(".chg").first()).toBeVisible();
    await expect(page.locator(".rcorner")).toHaveCount(0);
  });

  test("Shift and P opens the message in Review's corner, never by itself as the page opens again", async ({
    page,
  }) => {
    await withPr(page);
    await open(page, views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm"));
    await expect(page.locator(".chead h1")).toContainText("#12");
    const said = page.locator(".rmsg");
    await expect(said).toHaveCount(0);
    await page.keyboard.press("Shift+KeyP");
    await expect(said).toBeVisible();
    await page.reload();
    await expect(page.locator(".chead h1")).toContainText("#12");
    await page.waitForTimeout(500);
    await expect(said).toHaveCount(0);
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
    // Once the page has glided to it
    await rests(page);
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

  test("Review's message: a tree with a long line stays in its card, the page no wider for it", async ({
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
    const card = page.locator(".rmsg .treecard");
    await expect(card).toBeVisible();
    const [box, head] = [
      (await card.boundingBox())!,
      (await page.locator(".rmsg").boundingBox())!,
    ];
    expect(box.x + box.width).toBeLessThanOrEqual(head.x + head.width + 1);
    expect(await overflow(page)).toEqual([]);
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
    const large = page.locator(".modal.lbox img");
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
    await page.locator(".dockh").click({ position: { x: 4, y: 24 } });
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
    await page.keyboard.press("Shift+KeyP");
    await expect(page.locator(".rmsg h2")).toBeVisible();
    await pick(page, ".rmsg p");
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
    // Another page open: the way back opens Diff, and the message in its corner
    await page.evaluate(() => (location.hash = "#overview"));
    await expect(page.locator(".rmsg")).toHaveCount(0);
    await back.click();
    await expect(page.locator(".rmsg h2")).toBeVisible();
    await expect
      .poll(() => lit(page))
      .toBe("A reminder a minute before the tea is ready.");
    expect(page.url()).toContain("#diff");
    // With the window open, what's noted joins the note written there
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("f");
    await expect(page.locator(".dchip")).toHaveText("PR #12 · description");
  });

  test("a note left on a review message, from before a change had its PR's alone, reads as it did and opens the PR's message (ADR-166)", async ({
    page,
  }) => {
    await say(page);
    const entry = "branch:wt/steep-alarm";
    const { origin, headers } = server();
    await page.request.post(`${origin}/api/notes?project=tea-timer`, {
      headers,
      data: {
        id: "n-old",
        session: "s-old",
        entry,
        at: {
          pr: entry,
          text: "message",
          quote: "the tea is ready",
          from: { view: "review", entry, mode: "pr", label: "Review › PR" },
        },
        text: "Say why a minute",
        created: "2026-12-01T11:00:00.000Z",
      },
    });
    await open(page, views.pr.replace("&mode=pr", ""));
    await page.keyboard.press("t");
    const back = page.locator(".dnote .anchor").last();
    await expect(page.locator(".dnote")).toContainText("Say why a minute");
    await back.click();
    await expect(page.locator(".rmsg .prd-body")).toBeVisible();
    await expect.poll(() => lit(page)).toBe("the tea is ready");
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
 * GitHub's PRs, as gh would give them, and its count of them: the branches here named in `by` as those PRs, and `extra`, PRs whose branches aren't here.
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
  test.describe(`Overview's numbers and rows, ${width}px (ADR-160)`, () => {
    test.use({ viewport: { width, height: width < 900 ? 2400 : 1600 } });

    test("its name and the change next, its numbers, then each row: why it's there, where it merges, its size, its flows and what's next, all inside it; 5 a section at first", async ({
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
      await expect(page.locator(".ix-row .skel, .band .skel")).toHaveCount(0);
      await expect(page.locator(".hero h1")).toHaveText("tea-timer");
      await expect(page.locator(".hero-go")).toHaveText(
        /^Review #1[23] wt\/(steep-alarm|big)$/
      );
      // Beside the words that may end in an ellipsis, never in them: Chromium left it undrawn there once the window was resized
      await expect(page.locator(".hero-go > .prr .prmk")).toBeVisible();
      await expect(page.locator(".band .stat")).toHaveText([
        "Tree docs3",
        "Nodes10",
        /^References\d+$/,
        "Open changes2",
        "Commits2",
        "Pull requests41289",
        "Branches3",
        "Worktrees0",
      ]);
      const yours = page.locator(".ix-sec.yours");
      await expect(yours.locator(".ix-row")).toHaveCount(5);
      // Seven PRs at least, the page's own reads deciding where the draft sorts
      const all = Number(await yours.locator(".ix-count").textContent());
      expect(all).toBeGreaterThan(5);
      await expect(yours.locator(".pager-at")).toHaveText(`1–5 of ${all}`);
      const row = page.locator(".ix-row", { hasText: "#13" });
      await expect(row.locator(".ix-ref")).toHaveText("wt/big→wt/steep-alarm");
      await expect(row.locator(".ix-nums")).toHaveText(/^\+7,274 −31 flag/);
      await expect(row.locator(".ix-flow")).toHaveText("Brewing a cup");
      await expect(row.locator(".ix-go")).toHaveText("Review it");
      const wrong = await page.evaluate(() => {
        const out: string[] = [];
        for (const row of document.querySelectorAll(".ix-row")) {
          const r = row.getBoundingClientRect();
          const name = row.querySelector(".ix-title")?.textContent;
          for (const part of row.querySelectorAll(
            ".ix-body, .ix-tag, .ix-flow, .ix-ref, .ix-when, .ix-go"
          )) {
            const p = part.getBoundingClientRect();
            if (
              p.left < r.left + 4 ||
              p.right > r.right - 4 ||
              p.top < r.top + 4 ||
              p.bottom > r.bottom - 4
            ) {
              out.push(`${part.className} past the edge of ${name}`);
            }
          }
        }
        return out;
      });
      expect(wrong).toEqual([]);
      expect(await overflow(page)).toEqual([]);
    });

    test("a flow on a row opens in place, over the page, which stays; Esc gives it back", async ({
      page,
    }) => {
      await open(page, "#overview");
      const flow = page.locator(".ix-flow", { hasText: "Brewing a cup" });
      const at = page.url();
      await flow.first().click();
      await expect(page.locator(".pk")).toContainText("Brewing a cup");
      expect(page.url()).toBe(at);
      await page.keyboard.press("Escape");
      await expect(page.locator(".pk")).toHaveCount(0);
    });

    test("a row is pressed to its very edge, and nothing in it moves away from the pointer", async ({
      page,
    }) => {
      await fakePrs(page, {
        "wt/steep-alarm": { number: 12, state: "open", title: LONG_TITLE },
      });
      // Its top left, then its right end, over the card's round corner
      for (const [x, y] of [
        [2, 2],
        [-2, -14],
      ] as const) {
        await open(page, "#overview");
        const row = page.locator(".ix-row", { hasText: "#12" });
        await row.scrollIntoViewIfNeeded();
        await page.waitForTimeout(500);
        await still(page);
        const r = (await row.boundingBox())!;
        await page.mouse.move(
          x > 0 ? r.x + x : r.x + r.width + x,
          y > 0 ? r.y + y : r.y + r.height + y
        );
        await page.mouse.down();
        await page.waitForTimeout(200);
        expect(await row.boundingBox()).toEqual(r);
        await page.mouse.up();
        await expect(page).toHaveURL(
          /#review\?entry=branch%3Awt%2Fsteep-alarm/
        );
      }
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

      test("its numbers, its rows and its cards, as they looked", async ({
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
        await expect(page.locator(".ix-row", { hasText: "#13" })).toBeVisible();
        await expect(page.locator(".band .skel")).toHaveCount(0);
        expect(await overflow(page)).toEqual([]);
        // Its numbers counted up, its lanes and its map drawn
        await page.waitForTimeout(1500);
        await expect(page).toHaveScreenshot(
          `overview-prs-${Math.round(width * zoom)}-${zoom * 100}-${theme}.png`
        );
      });
    });
  }
}

test.describe("Diff's header, Review's (round 13, ADR-159)", () => {
  for (const width of [390, 1440]) {
    test.describe(`${width}px`, () => {
      test.use({ viewport: { width, height: width < 900 ? 844 : 900 } });

      test("the change and its size on the left; its progress, the verdict and the cards' tools on the right; the cards alone under it", async ({
        page,
      }) => {
        await open(page, views.diff);
        const bar = page.locator(".chead");
        await expect(bar.locator("h1 b")).toHaveText("wt/steep-alarm");
        await expect(bar.locator(".counts")).toHaveText(/^\+\d+ −\d+$/);
        await expect(bar.locator(".progress .num")).toHaveText("0/4");
        for (const name of ["Approve", "Request changes"]) {
          await expect(bar.getByRole("button", { name })).toBeVisible();
        }
        await expect(bar.locator(".nfilt")).toBeVisible();
        expect((await bar.boundingBox())!.height).toBe(40);
        expect(await overflow(page)).toEqual([]);
      });
    });
  }

  test("Check all marks every change listed, then reads Uncheck all, which unmarks them again", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, views.diff);
    const bar = page.locator(".chead");
    await bar.getByRole("button", { name: "Check all" }).click();
    await expect(bar.locator(".progress .num")).toHaveText("4/4");
    await bar.getByRole("button", { name: "Uncheck all" }).click();
    await expect(bar.locator(".progress .num")).toHaveText("0/4");
    await expect(bar.getByRole("button", { name: "Check all" })).toBeVisible();
  });
});

test.describe("Files says what the code is, not which docs name it (ADR-157)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("no word of a doc over the code, beside it or in the files' list; a hovered line shows nothing, and the code never moves", async ({
    page,
  }) => {
    await open(page, views.files);
    const line = page.locator('.vbody .fl[data-line="8"]');
    await line.waitFor();
    await still(page);
    const y = (await line.boundingBox())!.y;
    await line.hover();
    await page.waitForTimeout(300);
    expect((await line.boundingBox())!.y).toBe(y);
    for (const said of ["Brewing a cup", "named by", "no node"]) {
      await expect(page.locator("main"), said).not.toContainText(said);
    }
  });
});

/** How tall the top bar and the tabs are together, at 100%, and the slim bar zen leaves of them, its tab's room (ADR-170). */
const BARS = 79;
const SLIM = 14;

test.describe("zen: a switch (ADR-120, ADR-159)", () => {
  const hidden = (page: Page) =>
    page.evaluate(
      (slim) =>
        document.querySelector(".topbar")!.getBoundingClientRect().bottom <=
        slim * Number(document.documentElement.style.zoom || 1),
      SLIM
    );

  for (const width of [390, 1440]) {
    test.describe(`${width}px`, () => {
      const height = width < 900 ? 844 : 900;

      test.use({ viewport: { width, height } });

      test("Alt and Z folds the top bar and the tabs away, the page taking their height, its header as it was; again, or the box, and they're back", async ({
        page,
      }) => {
        await open(page, views.diff);
        const top = () =>
          page
            .locator(".chead")
            .evaluate((el) => Math.round(el.getBoundingClientRect().top));
        expect(await top()).toBe(BARS);
        await page.keyboard.press("Alt+KeyZ");
        await expect.poll(() => hidden(page)).toBe(true);
        await expect.poll(top).toBe(SLIM);
        expect((await page.locator(".chead").boundingBox())!.height).toBe(40);
        expect(
          await page
            .locator(".diffpanes")
            .evaluate((el) => Math.round(el.getBoundingClientRect().bottom))
        ).toBe(height);
        expect(await overflow(page)).toEqual([]);
        await page.keyboard.press("Control+Shift+KeyP");
        await page.keyboard.type("Zen");
        await expect(page.locator(".palette .pi.on .pl")).toHaveText(/^Zen: /);
        await page.keyboard.press("Enter");
        await expect.poll(top).toBe(BARS);
        expect(await hidden(page)).toBe(false);
      });
    });
  }

  test("nothing else turns it, on or off: no scroll either way, no pointer at the window's top, no other page, no Tab into bars that are away", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    const read = async (pane: string) => {
      const r = (await page.locator(pane).first().boundingBox())!;
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
      for (const by of [120, 120, 120, 120, -120, -40, -2000]) {
        await page.mouse.wheel(0, by);
        await page.waitForTimeout(80);
      }
      await page.mouse.move(700, 1);
      await page.waitForTimeout(300);
    };
    await open(page, views.diff, "dark", undefined, undefined, false, {});
    for (const away of [false, true]) {
      if (away) {
        await page.keyboard.press("Alt+KeyZ");
        await expect.poll(() => hidden(page)).toBe(true);
      }
      for (const [key, pane] of [
        ["Digit4", ".chgpane"],
        ["Digit3", ".wmain"],
        ["Digit2", ".chgpane"],
        ["Digit6", ".vbody"],
      ] as const) {
        await page.keyboard.press(key);
        await page.locator(pane).first().waitFor();
        await page.waitForTimeout(300);
        await read(pane);
        expect(await hidden(page), `${key} ${away}`).toBe(away);
      }
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(
          () => !!document.activeElement?.closest(".topbar > :not(.zentab)")
        )
      ).toBe(false);
    }
    expect(await hidden(page)).toBe(true);
  });

  test("its own tab says the page at the window's top, over nothing; the pointer or the keys on it have it say it leaves zen, and a press does", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, views.review, "dark", undefined, undefined, false, {});
    const tab = page.locator(".zentab");
    await expect(tab).toBeHidden();
    await page.keyboard.press("Alt+KeyZ");
    await expect.poll(() => hidden(page)).toBe(true);
    // How much of it is in sight, and what of the page lies under that
    const seen = () =>
      tab.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const main = document.querySelector("main")!.getBoundingClientRect();
        return [Math.round(r.bottom), Math.round(main.top - r.bottom)];
      });
    for (const [key, name] of [
      ["Digit2", "Review"],
      ["Digit3", "Wizard"],
      ["Digit4", "Diff"],
      ["Digit6", "Files"],
      ["Digit1", "Overview"],
    ] as const) {
      await page.keyboard.press(key);
      await expect(tab.locator("b")).toHaveText(name);
      await expect.poll(seen).toEqual([SLIM, 0]);
    }
    // The page's find, under it too
    await page.keyboard.press("Digit2");
    await page.keyboard.press("Control+KeyF");
    expect((await page.locator(".fd").boundingBox())!.y).toBeGreaterThan(SLIM);
    await page.keyboard.press("Escape");
    await tab.hover();
    await expect.poll(async () => (await seen())[0]).toBeGreaterThan(38);
    await expect(page.locator(".keytip")).toContainText(
      "The top bar and the tabs back"
    );
    await expect(page.locator(".keytip kbd")).toHaveText(["Alt", "Z"]);
    await page.mouse.move(700, 500);
    await expect.poll(async () => (await seen())[0]).toBe(SLIM);
    expect(await hidden(page)).toBe(true);
    await tab.click();
    await expect.poll(() => hidden(page)).toBe(false);
    await expect(tab).toBeHidden();
    // By the keys
    await page.keyboard.press("Alt+KeyZ");
    await tab.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => hidden(page)).toBe(false);
  });

  test("the setting has the app open in it, but on a phone, which has no key to leave it by", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, views.diff, "dark", undefined, undefined, false, {
      zen: true,
    });
    expect(await hidden(page)).toBe(true);
    await page.keyboard.press("Alt+KeyZ");
    await expect.poll(() => hidden(page)).toBe(false);
    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    await open(phone, views.diff, "dark", undefined, undefined, false, {
      zen: true,
    });
    expect(await hidden(phone)).toBe(false);
    await phone.close();
  });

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
    // Mid-slide frames, the bars partly away
    const some = (frames: { bar: number }[]) =>
      frames.some((f) => f.bar > SLIM + 5 && f.bar < BARS - 5);
    for (const to of [SLIM, BARS]) {
      let frames = await slide();
      // A machine too busy to draw any of them shows the two ends alone: back, and once more
      for (let i = 0; i < 5 && !some(frames); i++) {
        await page.waitForTimeout(900);
        await slide();
        await page.waitForTimeout(900);
        frames = await slide();
      }
      // The cards come with them, and fill the window to its foot
      expect(some(frames)).toBe(true);
      for (const f of frames) {
        expect(
          Math.abs(f.line - f.bar - (frames[0]!.line - frames[0]!.bar))
        ).toBeLessThanOrEqual(1.5);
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
    expect(frames.at(-1)!.bar).toBe(SLIM);
    expect(
      await pane.evaluate(
        (el) => el.scrollHeight - el.clientHeight - el.scrollTop
      )
    ).toBeLessThanOrEqual(1);
    // With less motion asked for, they're back at once
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator("html")).toHaveClass(/still/);
    expect((await slide())[1]!.bar).toBe(BARS);
  });

  test("every frame of the fold and of the way back, a line of code goes one way, no step past the slide's own", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await open(
      page,
      `#review?entry=commit%3A${process.env.TREEFY_E2E_MANY}`,
      "dark",
      undefined,
      undefined,
      false
    );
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
      // The app's bars but their slim one, 65 px at its size, and nothing more: the header is the same in zen
      expect(
        Math.abs((tops.at(-1)! - tops[0]!) * way - (BARS - SLIM) * 1.1)
      ).toBeLessThan(2);
      await page.waitForTimeout(900);
    }
  });

  for (const theme of ["light", "dark"] as const) {
    test(`1440px, ${theme}: the bars shown, then folded away`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page, views.diff, theme);
      await expect(page).toHaveScreenshot(`zen-shown-${theme}.png`);
      await page.keyboard.press("Alt+KeyZ");
      await expect.poll(() => hidden(page)).toBe(true);
      await page.waitForTimeout(400);
      await expect(page).toHaveScreenshot(`zen-hidden-${theme}.png`);
    });
  }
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

  test("Settings' search: open, you type at once, every section's rows left by their words, a letter left out too, Enter on to the first; Esc empties it, then closes", async ({
    page,
  }) => {
    await open(page, REVIEW);
    await page.keyboard.press("KeyP");
    const field = page.getByRole("searchbox", { name: "Search the settings" });
    const rows = page.locator(".sbody2 .srow .sl");
    await page.keyboard.type("marks");
    await expect(field).toHaveValue("marks");
    // Each under its section's name, the project's among them
    await expect(rows).toHaveText(["Start over"]);
    await expect(page.locator(".sbody2 h4")).toHaveText(["Review marks"]);
    await page.keyboard.press("Escape");
    await page.keyboard.type("change");
    await expect(rows.filter({ hasText: "Lines around a change" })).toHaveCount(
      1
    );
    await expect
      .poll(() => page.evaluate(() => CSS.highlights.get("set-all")?.size ?? 0))
      .toBeGreaterThan(1);
    await field.fill("mnmap");
    // The Lab's too, in a section of its own
    await expect(rows.filter({ hasText: "Minimap" })).toHaveText([
      "Minimap",
      "Minimap size",
    ]);
    await field.fill("ferry");
    await expect(page.getByText("Nothing called that.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("");
    await expect(rows.first()).toHaveText("Theme");
    // Empty, ↓ and ↑ go through the sections, round past an end, and Tab into the rows of the one open. From a row, / or a letter the
    // dialog has no key for goes back to it; its first row left takes A and D
    const tab = page.locator(".settings [role=tab][aria-selected=true]");
    await page.keyboard.press("ArrowDown");
    await expect(tab).toHaveText("Motion and sound");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(tab).toHaveText("Review marks");
    await page.keyboard.press("ArrowDown");
    await expect(tab).toHaveText("Look");
    await page.keyboard.press("Tab");
    await expect(
      page.locator(".srow", { hasText: "Theme" }).locator("button:focus")
    ).toHaveAttribute("aria-pressed", "true");
    // On the section itself the arrows and Tab do the same
    await tab.focus();
    await page.keyboard.press("ArrowDown");
    await expect(tab).toHaveText("Motion and sound");
    await expect(tab).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator(".srow button:focus")).toHaveCount(1);
    await page.keyboard.press("Slash");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    await page.keyboard.press("Enter");
    await expect(field).not.toBeFocused();
    await page.keyboard.press("KeyU");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("u");
    await field.fill("wrap");
    await page.keyboard.press("Enter");
    const wrap = page.getByRole("switch", { name: "Wrap long lines" });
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
      found.locator(".krow", { hasText: "Reviewed, and on to the next" })
    ).not.toHaveCount(0);
    await expect(found.locator(".dk").first()).toBeVisible();
    await expect(found.locator(".tours button").first()).toBeVisible();
    await expect(page.locator(".modal [aria-selected=true]")).toHaveCount(0);
    // A key by its cap, and a word with a letter left out
    await field.fill("alt z");
    await expect(found.locator(".krow").first()).toContainText(
      "Zen: the bars away"
    );
    await field.fill("whtespace");
    await expect(
      found.locator(".krow", { hasText: "Whitespace-only" }).first()
    ).toBeVisible();
    await field.fill("ferry");
    await expect(found).toHaveText("Nothing in Help says “ferry”.");
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("");
    await expect(page.locator(".modal [aria-selected=true]")).toHaveText(
      "Start"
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
    for (const section of ["Code", "Look", "Motion and sound"]) {
      await page.getByRole("tab", { name: section }).click();
      const rows = await page
        .locator(".sbody2 .srow:has(.sc button, .sc input) .sl")
        .allTextContents();
      expect(rows.length).toBeGreaterThan(0);
      const seen: string[] = [];
      for (let i = 0; i < rows.length + 4; i++) {
        await page.keyboard.press("KeyS");
        seen.push(
          await page.evaluate(
            () =>
              document.activeElement?.closest(".srow")?.querySelector(".sl")
                ?.textContent ?? ""
          )
        );
      }
      expect([...new Set(seen)]).toEqual(rows);
    }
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

for (const width of [390, 1440]) {
  test.describe(`Overview of a repo with a history, ${width}px`, () => {
    // Tall enough to hold the whole page, its right column's cards too
    test.use({ viewport: { width, height: width < 900 ? 3000 : 1700 } });

    for (const theme of ["light", "dark"] as const) {
      test(`${theme}: each page of recent commits loads with no hover; its parent, its linked repo and who wrote it beside them`, async ({
        page,
      }) => {
        await serveHarbor(page);
        await open(page, "#overview", theme, "harbor-api");
        const commits = page.locator(".recent");
        // Every row on the page read by itself: no skeleton waits on a hover
        await expect(commits.locator(".skel")).toHaveCount(0);
        await expect(commits.locator(".ix-row")).toHaveCount(5);
        await expect(page.locator(".ov-row")).toHaveText([
          /^Tteapot.*wt\/handle$/,
          "harbor-rootsuperproject",
          /^upstreamhttps:/,
          "RRobin Ash8",
          "SSam Lee7",
          "KKit Moss3",
        ]);
        expect(await overflow(page)).toEqual([]);
        await page.waitForTimeout(1200);
        await expect(page).toHaveScreenshot(`history-${width}-${theme}.png`);
        await commits.getByRole("button", { name: "Next" }).click();
        await expect(commits.locator(".skel")).toHaveCount(0);
        await expect(commits.locator(".ix-row")).toHaveCount(10);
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

/** Serves ferry, a clone of a bare origin, and its submodule with a long name (e2e/setup.ts). */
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
      await expect(page.locator(".chead h1 b")).toHaveText("wt/from-origin");
      await expect(page.locator(".chg[data-hunk]").first()).toContainText(
        "NIGHT"
      );
    });
  }
});

/** A change of the guide of long lines, or the steeper's class, picked in Diff: a card each (e2e/setup.ts). */
const wide = (file: string) =>
  `#diff?entry=commit%3A${process.env.TREEFY_E2E_WIDE}&file=${encodeURIComponent(file)}&hunk=0`;

test("at a phone's width a card cuts its file's folders before any of its name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, `#diff?entry=commit%3A${process.env.TREEFY_E2E_DEEP}`);
  const paths = await page.locator(".chg > .ch .fp").evaluateAll((all) =>
    all.map((el) => {
      const [dir, name] = [...el.children] as [HTMLElement, HTMLElement];
      return {
        name: name.textContent,
        cut: name.scrollWidth > name.clientWidth + 1,
        folders: dir.clientWidth,
      };
    })
  );
  expect(paths.length).toBeGreaterThan(10);
  expect(paths.filter((x) => x.cut && x.folders > 0)).toEqual([]);
});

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
      if (view === "review") {
        // No node explains the code, and a doc moved as it is needs none: both under one row
        await page.locator(".onerow", { hasText: "Everything else" }).click();
      }
      await expect(page.locator(".chg[data-hunk]")).toHaveCount(5);
      for (const says of [
        "renamed from docs/guide.md",
        "renamed from src/rooms/tea/leaf.ts",
        "now executable",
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
    await drawn(page, ".vbody");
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
    await open(page, "#overview");
    await page.evaluate(() => (location.hash = "#docs"));
    await page.locator(".atlas-stage .g-node").first().waitFor();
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
    await page.keyboard.type("Settings");
    await expect(page.locator(".palette .pi.on .pl")).toHaveText("Settings");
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
    const card = page.locator(".mo");
    await expect(card.locator("h2")).toHaveText("Merge order");
    const rows = card.locator(".mo-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveText(
      /^1The quay's bells rest between ten and six, but for a storm\.quay-api#12quay-web#5.*\+6 −2$/
    );
    // No hole in a row: its PRs right under its sentence, one or several (ADR-171)
    const holes = await rows.evaluateAll((all) =>
      all.map((x) =>
        Math.round(
          x.querySelector(".mo-prs")!.getBoundingClientRect().top -
            x.querySelector(".mo-says")!.getBoundingClientRect().bottom
        )
      )
    );
    expect(Math.max(...holes)).toBeLessThanOrEqual(10);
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
    await expect(rows.nth(1)).toHaveText(/quay-api#14draft/);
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
    await expect(card.locator(".mo-head .faint")).toHaveText("by size so far");
    await expect(rows.nth(1)).toContainText("The quay's bells");
    try {
      arrange(store, ["wt/quiet-bells"]);
      await expect(rows.nth(0)).toContainText("The quay's bells", {
        timeout: 15_000,
      });
      await expect(rows).toHaveCount(2);
      await expect(card.locator(".mo-head .faint")).toHaveText(
        "1 not placed yet"
      );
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

  test("where work stands is one graph of every repo, a line and a color each; the ones with no work are a line that opens (ADR-171)", async ({
    page,
  }) => {
    await openQuay(page, "#overview");
    const graph = page.locator(".lanes");
    const bases = graph.locator(".lg-row.base .lg-of");
    await expect(bases).toHaveCount(2);
    expect((await bases.allTextContents()).toSorted()).toEqual([
      "quay-api",
      "quay-web",
    ]);
    await expect(graph.locator("button.lg-row")).toHaveCount(4);
    const colors = await graph
      .locator(".lg-base")
      .evaluateAll((all) => all.map((x) => getComputedStyle(x).stroke));
    expect(new Set(colors).size).toBe(2);
    const more = graph.getByRole("button", { name: "+1 repo" });
    await more.click();
    await expect(bases).toHaveCount(3);
    await expect(graph.locator(".lg-row.base").last()).toContainText(
      "no work past its base"
    );
    expect(await overflow(page)).toEqual([]);
    // A lane opens its change, whichever repo it's in
    await graph.locator("button.lg-row", { hasText: "wt/empty-berth" }).click();
    await expect(page).toHaveURL(/#review\?entry=branch%3Awt%2Fempty-berth/);
  });

  test("a piece of work by its title, its agent's or yours: yours is written in place, wins, and names it in the change switcher too (ADR-171)", async ({
    page,
  }) => {
    const store = join(process.env.TREEFY_E2E_QUAY!, ".git/treefy");
    await quayPrs(page, {});
    const row = page.locator(".mo-row", { hasText: "The quay's bells" });
    const title = row.locator(".mo-title");
    try {
      await openQuay(page, "#overview");
      await expect(row).toHaveCount(1);
      await expect(title).toHaveCount(0);
      const says = (await row.locator(".mo-says").textContent())!;
      saveTaskLine(store, {
        entry: "branch:wt/quiet-bells",
        title: "Quiet nights",
        says,
        after: [],
        repos: [],
        written: "2026-12-01T10:00:00Z",
      });
      await expect(title).toHaveText("Quiet nights", { timeout: 15_000 });
      // Esc leaves it, Enter keeps it
      for (const [key, is] of [
        ["Escape", "Quiet nights"],
        ["Enter", "Bells at rest"],
      ] as const) {
        await row.hover();
        await row.getByRole("button", { name: "Rename Quiet nights" }).click();
        await row.getByRole("textbox").fill("Bells at rest");
        await page.keyboard.press(key);
        await expect(title).toHaveText(is);
      }
      await expect(page).toHaveURL(/#overview/);
      await row.locator(".mo-main").click();
      await expect(
        page.locator('.topbar .switch[title*="Bells at rest"] .label')
      ).toHaveText("Bells at rest");
      // With no words, the agent's again
      await page.goBack();
      await row.hover();
      await row.getByRole("button", { name: "Rename Bells at rest" }).click();
      await row.getByRole("textbox").fill("");
      await page.keyboard.press("Enter");
      await expect(title).toHaveText("Quiet nights");
    } finally {
      dropFile(store, "branch:wt/quiet-bells", "lines");
      rmSync(join(store, "titles.json"), { force: true });
    }
  });

  test("a long sentence is read whole, and a row is as tall as what it says", async ({
    page,
  }) => {
    const long =
      "A berth with no ship says so in place of nothing, so whoever stands on the quay at night knows it's free and no ship is due before morning.";
    await page.route(/\/api\/tasks\?/, async (route) => {
      const line = {
        after: [],
        entry: "branch:wt/empty-berth",
        repos: [],
        says: long,
        written: "2026-11-30T10:00:00Z",
      };
      await route.fulfill({ json: { lines: [line], links: [] } });
    });
    await quayPrs(page, {});
    await openQuay(page, "#overview");
    const says = page.locator(".mo-says").first();
    await expect(says).toHaveText(long);
    const { cut, lines, over } = await says.evaluate((x) => {
      const css = getComputedStyle(x);
      const prs = x.closest(".mo-row")!.querySelector(".mo-prs")!;
      return {
        cut: x.scrollHeight > x.clientHeight || css.overflow !== "visible",
        lines: x.clientHeight / Number(css.lineHeight.replace("px", "")),
        over:
          prs.getBoundingClientRect().top - x.getBoundingClientRect().bottom,
      };
    });
    expect(cut).toBe(false);
    expect(lines).toBeGreaterThan(2);
    // Its PRs under it, never on it
    expect(over).toBeGreaterThanOrEqual(0);
    const tall = await page
      .locator(".mo-row")
      .evaluateAll((all) => all.map((x) => x.getBoundingClientRect().height));
    expect(tall.length).toBeGreaterThan(1);
    expect(tall[0]).toBeGreaterThan(tall[1]!);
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
      row("feat: no bell between ten and six").locator(".ix-pr")
    ).toHaveText(["quay-api #12", "quay-web #5draft"]);
    await expect(
      row("feat: no bell between ten and six").locator(".ix-why")
    ).toHaveText("quay-web #5 is a draft");
    const tide = row("The tide table reads faster");
    await expect(tide.locator(".ix-go")).toHaveText("Review it");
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
    await expect(page.locator(".pgroup")).toHaveText(["quay-api", "quay-web"]);
    // Whose map it is reads from the list: its repo's name lit there
    const map = page.locator(".pgroup.on");
    await expect(map).toHaveText("quay-api");
    await expect(page.locator(".g-nodes > [data-id^='pr:']")).toHaveCount(2);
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
    await said(mark(".ix-pr", "#5"), "bad", BAD);
    // One icon for a change of several: the one that holds the others, each in its words
    await said(
      page
        .locator(".ix-row", { hasText: "no bell between" })
        .locator(".ix-ico .prmk"),
      "bad",
      `${READY}\n${BAD}`
    );
    await openQuay(page, "#diff?entry=branch%3Awt%2Fquiet-bells");
    await expect(page.locator(".chead .prr")).toHaveText([
      "quay-api #12",
      " quay-web #5",
    ]);
    await said(mark(".chead .prr", "#12"), "ok", READY);
    await said(mark(".chead .prr", "#5"), "bad", BAD);
    await openQuay(page, "#prs");
    await said(mark(".pitem", "#14"), "wait", HELD);
    // The merged ones once they're asked for
    await expect(page.locator(".pitem", { hasText: "#9" })).toHaveCount(0);
    await page.getByRole("button", { name: "Show merged and closed" }).click();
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
    await still(page);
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
    // Each a word that opens the file in place, whole over the lines it needs
    const file = card.locator(".pword", { hasText: deep }).first();
    await expect(file).toBeVisible();
    expect(await overflow(page)).toEqual([]);
    // One of them opens in place, the PR still picked under it once a press outside closes it
    const at = page.url();
    await card.locator(".pword", { hasText: /^src\/berths.ts$/ }).click();
    await expect(page.locator(".pk-h")).toContainText("quay-api/src/berths.ts");
    await expect(page.locator(".pk-l").first()).toBeVisible();
    await page.mouse.click(300, 700);
    await expect(page.locator(".pk")).toHaveCount(0);
    await expect(card).toContainText("#14");
    expect(page.url()).toBe(at);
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

  test("Files with none picked opens the workspace's own root tree, where it has no readme", async ({
    page,
  }) => {
    await openQuay(page, "#files");
    await expect(page.locator(".viewer .prose h1")).toBeVisible();
    await expect(page.locator(".viewer")).not.toContainText("isn't on disk");
  });

  test("a code reference in an inner repo's doc opens that repo's file, though another has one of its name; from its tree and from the code it names", async ({
    page,
  }) => {
    await openQuay(page, "#docs?doc=quay-web%2Fdocs%2Findex.md");
    // The node pressed reads in full, its code with it
    await page.locator(".docpanel .grp", { hasText: "bells" }).first().click();
    await page.locator(".pk .s-chip[data-is=code]").first().click();
    await expect(page.locator(".pk-h")).toContainText("quay-web/src/bells.ts");
    await expect(
      page.locator(".pk-l", { hasText: "function bells" })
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

  test("Review's message has a tab for each repo's PR, Q and E along them, and what's known of it in a line", async ({
    page,
  }) => {
    await quayPrs(page);
    await openQuay(page, `#review?${BELLS}&mode=pr`);
    const card = page.locator(".rmsg .prd-body");
    const tab = page.locator(".rmsg [role=tab][aria-selected=true]");
    await expect(page.locator(".rmsg [role=tab]")).toHaveCount(2);
    await expect(tab).toContainText("quay-api #12");
    await expect(card).toHaveText("What #12 does in quay-api.");
    await expect(page.locator(".rm-facts")).toContainText("+3 −1");
    await page.keyboard.press("e");
    await expect(tab).toContainText("quay-web #5");
    await expect(card).toHaveText("What #5 does in quay-web.");
    await expect(page.locator(".rm-facts a")).toHaveAttribute(
      "href",
      "https://example.com/quay-web/5"
    );
    await page.keyboard.press("q");
    await expect(tab).toContainText("quay-api #12");
  });

  test("Diff's corner has each repo's message too, a tab each", async ({
    page,
  }) => {
    await quayPrs(page);
    await openQuay(page, `#diff?${BELLS}`);
    await expect(page.locator(".rtell")).toBeVisible();
    await page.keyboard.press("Shift+KeyP");
    const said = page.locator(".rmsg .prd-body");
    await expect(said).toHaveText("What #12 does in quay-api.");
    await page.locator(".rmsg [role=tab]").nth(1).click();
    await expect(said).toHaveText("What #5 does in quay-web.");
  });

  test("a repo the change is in with no PR yet is named beside its PRs: in the menu, the header and Overview", async ({
    page,
  }) => {
    await quayPrs(page, {
      "pr:quay-web:5": {
        id: "branch:quay-web:wt/quiet-bells",
        number: undefined,
        state: "local",
        url: undefined,
      },
    });
    await openQuay(page, `#review?${BELLS}`);
    const says = "quay-web · no PR yet";
    await expect(page.locator(".chead .noyet")).toHaveText(says);
    await page
      .getByRole("button", { name: "Switch the change under review" })
      .or(page.locator(".switch:has(.prmk)"))
      .first()
      .click();
    await expect(
      page.locator(".mi", { hasText: "no bell between" }).locator(".noyet")
    ).toHaveText(says);
  });
});

test("a change no tree doc explains opens on its code under Everything else, its PR's message a press away, its trees drawn (ADR-144, ADR-159)", async ({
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
  await expect(
    page.locator(".onerow", { hasText: "Everything else" })
  ).toBeVisible();
  await expect(page.locator(".oneread .chg").first()).toContainText("names.ts");
  const said = page.locator(".rmsg");
  await expect(said).toHaveCount(0);
  await page.getByRole("button", { name: "Read the message" }).click();
  await expect(said.locator(".treecard")).toHaveCount(1);
  await expect(said).toContainText("A bell's name");
});

test("on a phone the PRs and the docs are their list, no map behind it: a doc picked is read in its place, and A gives the list back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "#prs");
  await expect(page.locator(".pitem").first()).toBeVisible();
  await expect(page.locator(".atlas-stage")).toBeHidden();
  await open(page, "#docs");
  await expect(page.locator(".atlas-stage")).toBeHidden();
  await page.locator(".flowitem", { hasText: "Brewing a cup" }).click();
  await expect(page.locator(".docpanel h1")).toHaveText("Brewing a cup");
  expect(await overflow(page)).toEqual([]);
  await page.keyboard.press("a");
  await expect(page.locator(".flowitem").first()).toBeVisible();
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
  await page.getByRole("tab", { name: "Your data" }).click();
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
  await page.locator(".onerow").nth(1).click();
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
  // The first press says what isn't read, the second approves it all the same, the third takes it back
  for (let k = 0; k < 3; k++) {
    await page.keyboard.press("r");
    await page.waitForTimeout(300);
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
    expect.arrayContaining(["ix-main", "onerow", "ch"])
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
  await page.getByRole("tab", { name: "Your data" }).click();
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

/** The review of a long file's one change, as if you had checked an earlier version of it: what moved since is what's new. */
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

for (const width of [1440, 390]) {
  test(`${width}px: what moved since your check alone, by the header's switch, the code clear of the minimap's strip`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await readBefore(page);
    await open(page, `#diff?entry=commit%3A${process.env.TREEFY_E2E_LONG}`);
    const since = page.getByRole("button", { name: "Since your last check" });
    await expect(since).toHaveAttribute("aria-pressed", "true");
    const card = page.locator(".chg").first();
    await expect(card.locator(".cl.add .src")).toHaveCount(1);
    await expect(card.locator(".cl.del .src")).toHaveText([
      "export const step200 = (n: number) => n * 9;",
    ]);
    await expect(card.locator(".ch")).toContainText("since your check");
    expect(await overflow(page)).toEqual([]);
    await since.click();
    await expect(since).toHaveAttribute("aria-pressed", "false");
    await expect(card.locator(".cl.del .src")).not.toHaveText([
      "export const step200 = (n: number) => n * 9;",
    ]);
    await page.locator(".minimap.on").waitFor();
    await page.waitForTimeout(300);
    const at = await page.evaluate(() => {
      const of = (s: string) =>
        document.querySelector(s)!.getBoundingClientRect();
      return {
        strip: of(".minimap .mm").width,
        left: of(".minimap .mmview").left,
        code: of(".minimap ~ .cscroll").right,
      };
    });
    expect(at.strip).toBe(14);
    expect(at.code).toBeLessThanOrEqual(at.left);
    expect(await overflow(page)).toEqual([]);
  });
}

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
        await expect
          .poll(async () => (await popped(page)).in, `at ${part}`)
          .toBe(true);
        if (height < 500) {
          expect((await popped(page)).more, `at ${part}`).toBe(true);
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
    ["the Wizard", views.wizard, ".wizard > .sideline"],
    ["Files", views.files, ".split2 > .sideline"],
    ["Overview", views.overview, ".grid-2 > .sideline"],
    ["the PRs", views.prs, ".atlas-wrap > .sideline"],
    ["Docs", views.docs, ".atlas-wrap > .sideline"],
    ["Diff", views.diff, ".diffpanes > .sideline"],
  ] as const) {
    test(`${name}: Shift and ← moves its line left, Shift and → right, that one alone; kept as the page opens again`, async ({
      page,
    }) => {
      // Overview has its second column once a PR is open
      await fakePrs(page, {
        "wt/big": { number: 13, state: "open", title: "A big record" },
      });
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

  test("Review's tree: W and S walk what's to review, D goes in to the code, A back out and up", async ({
    page,
  }) => {
    await open(page, views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm"));
    const row = page.locator(".onerow.sel");
    await expect(row).toHaveCount(1);
    const first = await row.textContent();
    await page.keyboard.press("KeyS");
    await expect(row).not.toHaveText(first!);
    const next = await row.textContent();
    await page.keyboard.press("KeyD");
    await expect(page.locator(".oneread .chg.sel")).toBeVisible();
    await page.keyboard.press("KeyA");
    await expect(page.locator(".oneread .chg.sel")).toHaveCount(0);
    await expect(row).toHaveText(next!);
    await page.keyboard.press("KeyW");
    await expect(row).toHaveText(first!);
    // S and D in one frame: D goes in to the node S went to
    await page.evaluate(async () => {
      for (const code of ["KeyS", "KeyD"]) {
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: code.at(-1)!.toLowerCase(),
            code,
            bubbles: true,
          })
        );
        for (let i = 0; i < 20; i++) {
          await Promise.resolve();
        }
      }
    });
    await expect(page.locator(".oneread .chg.sel")).toBeVisible();
    await expect(row).toHaveText(next!);
  });

  test("Shift and W or S scroll what ↑ and ↓ do, wherever the keys are: Review's changes from its tree, Diff, a dialog", async ({
    page,
  }) => {
    // How far a key scrolls, once the browser says the scroll ended: a busy machine draws it late
    const step = async (key: string, pane: string) => {
      const from = page.locator(pane);
      const was = await from.evaluate((p) => p.scrollTop);
      const ended = from.evaluate(
        (p, was) =>
          new Promise<number>((done) => {
            // An end with nothing moved is the landing's before it, told late
            p.addEventListener(
              "scrollend",
              () => p.scrollTop !== was && done(p.scrollTop)
            );
            setTimeout(() => done(p.scrollTop), 10_000);
          }),
        was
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
    await page.setViewportSize({ width: 1440, height: 420 });
    await page.keyboard.press("KeyP");
    await page.getByRole("tab", { name: "Look" }).click();
    // Out of its search, on to its first row
    await page.keyboard.press("Tab");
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
    await page.locator(".chead .counts").click();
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

test("a check rings, an uncheck is quiet", async ({ page }) => {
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
  await open(page, views.review.replace("wt%2Fbig", "wt%2Fsteep-alarm"));
  const ck = page.locator(".chg > .ch .ck").first();
  await ck.click();
  await expect.poll(struck).toContain(1319);
  await ck.click();
  await page.waitForTimeout(200);
  expect(await struck()).toEqual([]);
});

test.describe("Check all turns into Uncheck all, to start again (round 19)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const [name, hash, bar] of [
    ["Diff", views.diff, ".chead"],
    ["the Wizard", views.wizard, ".whead"],
  ] as const) {
    test(`${name}: with the noise hidden too, all of it unmarked as one step undo takes back`, async ({
      page,
    }) => {
      await open(page, hash);
      const all = page.locator(bar).locator(".ckall");
      const marks = () =>
        page.evaluate(
          () =>
            document.querySelectorAll(".chg.done, .wi.done, .chg .ck.done")
              .length
        );
      // Marks are kept by change: what the test before left marked, its page closed before the last was saved, unmarked first
      await expect(all).toBeVisible();
      if ((await all.textContent()) === "Uncheck all") {
        await all.click();
      }
      await expect(all).toHaveText("Check all");
      // It turns at once, all it may do done; the must-read left for its own check: checked one by one till all is
      await all.click();
      await expect(all).toHaveText("Uncheck all");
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
      await expect(all).toHaveText("Uncheck all");
      if (name !== "the Wizard") {
        // Reviewed hidden: nothing listed, and still all of it
        await page.keyboard.press("Shift+KeyF");
        await page
          .locator(".menu .mi", { hasText: /reviewed/i })
          .first()
          .click();
        await page.keyboard.press("Escape");
        await expect(all).toHaveText("Uncheck all");
      }
      const done = await marks();
      await all.click();
      await expect(all).toHaveText("Check all");
      expect(await page.locator(".chg.done, .wi.done").count()).toBe(0);
      await page.keyboard.press("Control+KeyZ");
      await expect(all).toHaveText("Uncheck all");
      await expect.poll(marks).toBe(done);
      if (name === "the Wizard") {
        // Taken back from another page too: the steps read with nothing to mark among them
        await all.click();
        await expect(all).toHaveText("Check all");
        await page.keyboard.press("Digit2");
        await expect(page.locator(".chgpane")).toBeVisible();
        await page.keyboard.press("Digit3");
        await expect(all).toHaveText("Check all");
        await page.keyboard.press("Control+KeyZ");
        await expect(all).toHaveText("Uncheck all");
        await expect.poll(marks).toBe(done);
      }
      if (name === "Diff") {
        // Its key does what it says: Backspace twice, with nothing listed
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Backspace");
        await expect(all).toHaveText("Check all");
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
    await expect(page.locator(".hero h1")).toBeVisible();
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
    await expect(page.locator(".hero h1")).toBeVisible();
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
  await switchTo(page, "harbor-web");
  await expect(projectOpen(page)).toHaveText("harbor-web");
  await expect(page).toHaveURL(/#overview$/);
  await switchTo(page, "harbor-api");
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

  test("a sent note edited keeps its new words over a fold and a reload, until it's sent or let go", async ({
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
    await page.reload();
    await expect(page.locator(".dedit")).toBeVisible();
    await expect(field).toHaveValue("Steep it longer, four minutes");
    // Let go, and edited again: the note's own words, none of the edit let go
    await page.locator(".dedit").getByRole("button").click();
    await expect(field).toHaveValue("");
    await note.getByRole("button", { name: "Edit the note" }).click();
    await expect(field).toHaveValue("Steep it longer");
    await page.locator(".dedit").getByRole("button").click();
    await page.reload();
    await expect(field).toHaveValue("");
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
    await fakePrs(page, {}, AWAY.slice(0, 2));
    await open(page, "#overview");
    const rows = page.locator(".ix-main");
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
    // Its Esc, in the head, is a button too
    const close = page.getByRole("button", { exact: true, name: "Close" });
    for (const next of [cancel, connect, close, link]) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
    await page.keyboard.press("Shift+Tab");
    await expect(close).toBeFocused();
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
    await expect(page.locator(".fl").first()).toBeVisible();
    await expect(marks).toHaveCount(0);
  });

  test("the search reads the side picked: a hit after the change is on its line there, wherever you searched before", async ({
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
    await expect(page.locator(".sx-h .ln")).toHaveText("2");
    await page.locator(".sx-q button", { hasText: "After" }).click();
    await expect(page.locator(".sx-h .ln")).toHaveText("10");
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

test("Review's tree by the keys and a screen reader: a row is a button named by its node, Enter twice marks all under it, Backspace twice takes it back", async ({
  page,
}) => {
  await open(
    page,
    "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&node=0"
  );
  const row = page.locator(".onerow.sel");
  await expect(row).toHaveCount(1);
  await expect(row.getByRole("button").first()).toHaveAccessibleName(/\w/);
  const left = () => page.locator(".onerow .ck:not(.done)").count();
  // Marks are kept by change: what a test before left marked is unmarked first
  const press = async (key: string) => {
    await page.keyboard.press(key);
    await page.keyboard.press(key);
    await page.waitForTimeout(300);
  };
  await press("Backspace");
  const all = await left();
  expect(all).toBeGreaterThan(1);
  await press("Enter");
  const now = await left();
  expect(now).toBeLessThan(all);
  await page.keyboard.press("Control+KeyZ");
  await expect.poll(left).toBe(all);
  await page.keyboard.press("Control+Shift+KeyZ");
  await expect.poll(left).toBe(now);
  await page.locator(".onerow").first().waitFor();
  await page.keyboard.press("Control+KeyZ");
  await expect.poll(left).toBe(all);
});

test("with less motion asked for, a doc's node asked for is there at once, not scrolled to", async ({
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
  await page.locator(".dsec", { hasText: "part 9" }).waitFor();
  const tops = await page.evaluate(async () => {
    const pane = document.querySelector(".docpanel")!;
    const all = [...document.querySelectorAll<HTMLElement>(".dsec")];
    const { sec } = all.find((x) =>
      x.textContent!.startsWith("part 9")
    )!.dataset;
    location.hash += `&node=${sec}`;
    // The page's own scroll, once it has read the address
    await new Promise((done) => setTimeout(done, 300));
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
      await drawn(page, el);
      const was = file.reads;
      const changes = await page.evaluate(async (el) => {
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
      return { reads: file.reads - was, drawn: changes };
    },
  };
}

test.describe("what a view reads itself follows the files as the server tells a change", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Review: the code a node names is the branch's now, each time it opens; the page reads none of it", async ({
    page,
  }) => {
    const teas = (line: string) =>
      `${line}export function teaOf(name: string) {\n  return name;\n}\n`;
    const { file, tell } = await told(page, "src/teas.ts", teas(""));
    await open(
      page,
      "#review?entry=branch%3Awt%2Fsteep-alarm&doc=docs%2Fbrew.md&node=0.0"
    );
    expect(await tell(".oneread")).toEqual({ reads: 0, drawn: 0 });
    // A node the change leaves alone names its code last: a word, which opens it right there
    const word = page.locator(".oneread .s-chip[data-is=code]", {
      hasText: "teaOf",
    });
    const line = page.locator(".pk-l", { hasText: "function teaOf" });
    await word.click();
    await expect(line).toHaveAttribute("data-line", "1");
    await page.keyboard.press("Escape");
    file.says = teas("// Every tea we have\n\n");
    await tell(".oneread");
    await word.click();
    await expect(line).toHaveAttribute("data-line", "3");
  });

  test("Review: a change read again leaves you where you read, its tree and the code scrolled as they were", async ({
    page,
  }) => {
    await told(page, "none", "");
    let more = "";
    await page.route(/\/api\/review\?/, async (route) => {
      // Read whole each time, whatever copy the page holds
      const url = route
        .request()
        .url()
        .replaceAll(/&(after|have)=[^&]*/g, "");
      const res = await route.fetch({ url });
      const json = await res.json();
      json.docs[0].tree += more;
      return route.fulfill({ response: res, json });
    });
    await open(page, views.review);
    const read = page.locator(".oneread").locator("..");
    await expect(page.locator(".onerow.sel")).toContainText("steep");
    await read.evaluate((el) => (el.scrollTop = 900));
    await page.waitForTimeout(400);
    const at = await page.locator(".onerow.sel").textContent();
    const line = page.locator(".chg:has(.cl)").last();
    await still(page);
    const was = (await line.boundingBox())!.y;
    more = "\n+└── a biscuit with it";
    await page.evaluate(() => dispatchEvent(new Event("told")));
    await expect(
      page.locator(".onerow", { hasText: "a biscuit with it" })
    ).toBeVisible();
    // A node came over it, and what you read stayed where it was on screen
    await expect(page.locator(".onerow.sel")).toHaveText(at!);
    expect((await line.boundingBox())!.y).toBe(was);
  });

  test("Diff: its list of files says the change as it's read again, and a check there is of the lines there now", async ({
    page,
  }) => {
    await told(page, "none", "");
    let more: string[] = [];
    await page.route(/\/api\/review\?/, async (route) => {
      const url = route
        .request()
        .url()
        .replaceAll(/&(after|have)=[^&]*/g, "");
      const res = await route.fetch({ url });
      const json = await res.json();
      json.files
        .find((f: { path: string }) => f.path === "src/log.ts")
        .hunks[0].lines.push(...more);
      return route.fulfill({ response: res, json });
    });
    await open(page, views.diff);
    const row = page.locator('.filespane [data-path="src/log.ts"]');
    await expect(row.locator(".cnt")).toHaveText("+1 −0");
    more = ["+// two", "+// three"];
    await page.evaluate(() => dispatchEvent(new Event("told")));
    await expect(row.locator(".cnt")).toHaveText("+3 −0");
    // A press right as it came marks none of it (modules/review/news.ts)
    await page.waitForTimeout(1200);
    await row.locator(".ck").click();
    await expect(row).toHaveClass(/done/);
    await expect(
      page.locator(".chg", { hasText: "src/log.ts" }).first()
    ).toHaveClass(/done/);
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
      "Review's node the change leaves alone",
      `#review?entry=commit%3A${"$LONG"}&node=0&doc=`,
      ".blk[data-on]",
    ],
  ] as const) {
    test(`${name}: the doc read is the one named, a slow answer for the one before dropped, and follows the disk`, async ({
      page,
    }) => {
      const at = view.replace("$LONG", process.env.TREEFY_E2E_LONG!);
      const doc = (more: string) =>
        `# A cup\n\n\`\`\`tree\nA cup: pour${more}\n└── pour${more}\n\`\`\`\n`;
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

test("a link into a linked repo opens its doc over the page, its code and its own links with it; your project and your page stay (ADR-156)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await serveHarbor(page);
  const api = join(process.env.TREEFY_E2E_API!, "docs/index.md");
  const teapot = process.env.TREEFY_E2E_TEAPOT!;
  const was = readFileSync(api, "utf-8");
  writeFileSync(
    api,
    `${was}\n## booking\n\nThe crew's tea is [[teapot/docs/pour#warm the pot]].\n`
  );
  mkdirSync(join(teapot, "docs"), { recursive: true });
  writeFileSync(
    join(teapot, "docs/index.md"),
    "# teapot\n\n```tree\nteapot: holds the tea\n└── pouring: [[docs/pour]]\n```\n"
  );
  writeFileSync(
    join(teapot, "docs/pour.md"),
    "# Pouring\n\n```tree\nPouring: a cup from the pot\n├── warm the pot → src/spout.ts#warm\n└── back to [[docs/index]]\n```\n"
  );
  mkdirSync(join(teapot, "src"), { recursive: true });
  writeFileSync(
    join(teapot, "src/spout.ts"),
    "export function warm() {\n  return 80;\n}\n"
  );
  try {
    await open(
      page,
      "#docs?doc=docs%2Findex.md",
      "dark",
      "harbor-api",
      undefined,
      false
    );
    const at = page.url();
    await page
      .locator(".prose [data-doc]", { hasText: "warm the pot" })
      .click();
    const card = page.locator(".pk");
    // The first press connects teapot and reads it, behind what the other checks have the server read
    await expect(card.locator("h3")).toHaveText("warm the pot", {
      timeout: 20_000,
    });
    // Its code is teapot's, read there
    await card.locator(".s-chip[data-is=code]").click();
    await expect(card.locator(".pk-l.hit").first()).toContainText(
      "function warm"
    );
    await page.keyboard.press("KeyA");
    await expect(card.locator("h3")).toHaveText("warm the pot");
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    expect(page.url()).toBe(at);
    await expect(
      page.locator(".topbar [aria-label='Switch project']")
    ).toContainText("harbor-api");
  } finally {
    writeFileSync(api, was);
  }
});
