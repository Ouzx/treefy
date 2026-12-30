import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, rests } from "./open";
import { test } from "./test";

// Review as one page beside its tree (ADR-158), on a made-up bakery (e2e/bakehouse.ts): the two go together, and what you read never
// moves but by your own hand

const AGAIN = "#review?entry=branch%3Awt%2Forder-again";

/** Where the server lists its repos, and what lets a request in. */
function served() {
  const url = new URL(process.env.TREEFY_E2E_URL!);
  return {
    projects: `${url.origin}/api/projects`,
    headers: {
      authorization: `Bearer ${url.searchParams.get("key")}`,
      "content-type": "application/json",
    },
  };
}

/** Opens the change, its marks and what was read of it before forgotten, on the browser's own clock. */
async function read(
  page: Page,
  { hash = "", theme = "dark" as "light" | "dark" } = {}
) {
  rmSync(join(process.env.TREEFY_E2E_BAKEHOUSE!, ".git/treefy/review.json"), {
    force: true,
  });
  const { projects, headers } = served();
  const r = await page.request.post(projects, {
    data: { path: process.env.TREEFY_E2E_BAKEHOUSE },
    headers,
  });
  expect(r.ok()).toBe(true);
  await open(page, `${AGAIN}${hash}`, theme, "bakehouse", undefined, false, {});
  await page.locator(".blk .says").first().waitFor({ state: "attached" });
  await page.waitForTimeout(400);
}

/** git in the bakery, as your agent. */
const git = (...args: string[]) =>
  String(
    execFileSync("git", [
      "-C",
      process.env.TREEFY_E2E_BAKEHOUSE!,
      "-c",
      "user.name=Ada",
      "-c",
      "user.email=ada@example.com",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ])
  ).trim();
/** Your agent's commit on the branch: each file's text turned into another. Gives what puts the branch back. */
function commits(files: Record<string, (text: string) => string>) {
  git("checkout", "-q", "wt/order-again");
  const head = git("rev-parse", "HEAD");
  for (const [path, turn] of Object.entries(files)) {
    const at = join(process.env.TREEFY_E2E_BAKEHOUSE!, path);
    writeFileSync(at, turn(readFileSync(at, "utf-8")));
  }
  git("add", "-A");
  git("commit", "-qm", "fix: as you asked");
  return () => {
    git("checkout", "-q", "wt/order-again");
    git("reset", "-q", "--hard", head);
    git("checkout", "-q", "main");
  };
}

/** A node's row in the tree, by its words. */
const row = (page: Page, name: string) =>
  page.locator(".flowpane .onerow:not(.same)", {
    has: page.locator(".onename", { hasText: new RegExp(`^${name}$`) }),
  });

/** What's picked in the tree and on the page, how far under the pane's top it stands, and how far down the tree's pane its row is. */
const stands = (page: Page) =>
  page.evaluate(() => {
    const pane = document.querySelector(".chgpane")!;
    // A case picked is lit in its algorithm
    const on = document.querySelector(".case[data-on], .blk[data-on]");
    const sel = document.querySelector(".onerow.sel");
    const tree = document.querySelector(".flowpane")!.getBoundingClientRect();
    const r = sel?.getBoundingClientRect();
    return {
      row: sel?.querySelector(".onename")?.textContent,
      node: on?.querySelector(".onetitle :is(h2, h3, h4) > span")?.textContent,
      // How far what it opens on is from where a title comes to: the room over that isn't counted, as a flow has more of it
      y: on
        ? on.firstElementChild!.getBoundingClientRect().top -
          pane.getBoundingClientRect().top -
          16
        : undefined,
      down: r && (r.top + r.height / 2 - tree.top) / tree.height,
      top: pane.scrollTop,
      hash: location.hash,
      steps: history.length,
    };
  });
const rest = async (page: Page, ms = 700) => {
  await page.waitForTimeout(ms);
  await rests(page);
};
/** Puts the pointer over the page and turns the wheel, a notch at a time. */
async function wheel(page: Page, notches: number, by = 120, gap = 30) {
  const r = (await page.locator(".chgpane").boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  for (let i = 0; i < notches; i++) {
    await page.mouse.wheel(0, by);
    await page.waitForTimeout(gap);
  }
}
/** Each frame's pick while `act` goes on, and how far what was in the page's middle a frame before has moved on screen, as drawn. */
async function watched(page: Page, act: () => Promise<unknown>) {
  await page.evaluate(() => {
    const out = { picks: [] as string[], moves: [] as number[], stop: false };
    const pane = document.querySelector(".chgpane")!.getBoundingClientRect();
    let last: { el: Element; y: number } | undefined;
    Object.assign(window, { watched: out });
    const frame = () => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        const now = document.querySelector(".onerow.sel .onename")?.textContent;
        if (now && out.picks.at(-1) !== now) {
          out.picks.push(now);
        }
        const top = (el: Element) => el.getBoundingClientRect().top;
        if (last?.el.isConnected) {
          out.moves.push(Math.round(top(last.el) - last.y));
        }
        const el = document.elementFromPoint(
          pane.left + pane.width / 2,
          pane.top + pane.height / 2
        );
        last = el?.closest(".blk") ? { el, y: top(el) } : undefined;
      };
      port2.postMessage(0);
      if (!out.stop) {
        requestAnimationFrame(frame);
      }
    };
    frame();
  });
  await act();
  return page.evaluate(() => {
    const { watched: out } = window as unknown as {
      watched: { picks: string[]; moves: number[]; stop: boolean };
    };
    out.stop = true;
    return out;
  });
}
/** How far something on the page strays on screen, frame by frame, while `act` goes on. */
async function strays(
  page: Page,
  what: string,
  text: string,
  act: () => Promise<unknown>
) {
  await page.evaluate(
    ([what, text]) => {
      const el = [...document.querySelectorAll(what)].find(
        (x) =>
          x.textContent.includes(text) && x.getBoundingClientRect().height > 0
      );
      if (!el) {
        throw new Error(`no ${text} on the page`);
      }
      const from = el.getBoundingClientRect().top;
      const out = { most: 0, frames: 0, stop: false };
      Object.assign(window, { strays: out });
      // As each frame is drawn: an observer of a size changed in it is told once all of it is laid out, before it's painted. A task after
      // the frame may come after another one, and sees what that changed before the page has held it in place
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.cssText = "position: fixed; height: 1px; width: 1px";
      const drawn = new ResizeObserver(() => {
        out.frames += 1;
        out.most = Math.max(
          out.most,
          el.isConnected
            ? Math.abs(el.getBoundingClientRect().top - from)
            : Infinity
        );
      });
      drawn.observe(probe);
      const frame = () => {
        if (out.stop) {
          drawn.disconnect();
          probe.remove();
          return;
        }
        probe.style.width = probe.style.width === "1px" ? "2px" : "1px";
        requestAnimationFrame(frame);
      };
      frame();
    },
    [what, text]
  );
  await act();
  return page.evaluate(() => {
    const { strays: out } = window as unknown as {
      strays: { most: number; frames: number; stop: boolean };
    };
    out.stop = true;
    return out.most;
  });
}

test.use({ viewport: { width: 1440, height: 900 } });

test.describe("a pick brings the page to it", () => {
  test("by a press or a key, a node lands at the same place, and the tree's pick passes through no other on the way", async ({
    page,
  }) => {
    await read(page);
    for (const name of [
      "3. changed",
      "Old Bridge",
      "4. called off",
      "Last House",
    ]) {
      const seen = await watched(page, async () => {
        await row(page, name).click();
        await rest(page);
      });
      expect(seen.picks.slice(1), name).toEqual([name]);
      const pressed = await stands(page);
      expect(pressed).toMatchObject({ row: name, node: name });
      expect(Math.abs(pressed.y!), name).toBeLessThanOrEqual(1);
      await page.keyboard.press("KeyW");
      await rest(page);
      await page.keyboard.press("KeyS");
      await rest(page);
      const keyed = await stands(page);
      expect(keyed.row, name).toBe(name);
      expect(Math.abs(keyed.y! - pressed.y!), name).toBeLessThanOrEqual(1);
    }
  });

  test("a wheel in the middle of it has the page at once: it goes nowhere but where the wheel says", async ({
    page,
  }) => {
    await read(page);
    await wheel(page, 0);
    // A moment after the page has the wheel, however late that is
    await page.locator(".chgpane").evaluate((el) =>
      Object.assign(window, {
        turned: new Promise((done) =>
          el.addEventListener("wheel", () => setTimeout(done, 120), {
            once: true,
            passive: true,
          })
        ),
      })
    );
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("KeyS");
    }
    await page.waitForTimeout(60);
    await page.mouse.wheel(0, -120);
    await page.evaluate(
      () => (window as unknown as { turned: Promise<void> }).turned
    );
    const at = await stands(page);
    await rest(page);
    const after = await stands(page);
    expect(after.top).toBe(at.top);
    expect(after.row).toBe(after.node);
  });

  test("with less motion asked for, the same places at once", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await read(page);
    await page.keyboard.press("KeyS");
    await page.keyboard.press("KeyS");
    await page.waitForTimeout(50);
    const at = await stands(page);
    expect(at).toMatchObject({ row: "3. changed", node: "3. changed" });
    expect(Math.abs(at.y!)).toBeLessThanOrEqual(1);
    await rest(page);
    expect((await stands(page)).top).toBe(at.top);
  });

  test("Alt and S stops at every change, those not drawn yet too, and Alt and W at the same ones back", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await read(page);
    const walk = async (key: string) => {
      const out: string[] = [];
      for (;;) {
        await page.keyboard.press(key);
        await rest(page, 90);
        const at = new URLSearchParams(page.url().split("?").at(-1));
        const now = `${at.get("file")} ${at.get("hunk")}`;
        if (out.at(-1) === now || out.length > 60) {
          return out;
        }
        out.push(now);
      }
    };
    await row(page, "1. placed").click();
    await rest(page);
    const down = await walk("Alt+KeyS");
    // Every change there is, as Diff lists them
    const files = new Set(down.map((x) => x.split(" ")[0]));
    expect([...files].filter((f) => f!.startsWith("src/round/"))).toHaveLength(
      12
    );
    expect(files).toContain("test/again.test.ts");
    const up = await walk("Alt+KeyW");
    expect(up.toReversed()).toEqual([
      "src/orders/order.ts 0",
      ...down.slice(0, -1),
    ]);
  });

  test("from its first node to its verdict by S alone, no pane is empty, and past the last node comes the verdict", async ({
    page,
  }) => {
    await read(page);
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) {
      const { row: now } = await stands(page);
      if (seen.at(-1) === now) {
        break;
      }
      seen.push(now!);
      // What the pick stands for is there to read
      await expect(
        page.locator(":is(.blk, .case)[data-on]").first()
      ).toBeInViewport();
      await page.keyboard.press("KeyS");
      await page.waitForTimeout(350);
    }
    expect(seen).toEqual([
      "an order",
      "1. placed",
      "3. changed",
      "4. called off",
      "5. ordered again",
      "what each asks",
      "of a loaf",
      "of a cake",
      "keepOrder",
      "a whole week",
      "the oven",
      "its floor",
      "the back row",
      "the left tray",
      "its third tin",
      "the loaf in it",
      "its crust",
      "the corner of it",
      "the seeds there",
      "the darkest seed",
      "its scent",
      "the memory of it",
      "Mill Lane",
      "Baker Street",
      "Old Bridge",
      "Church Hill",
      "The Quay",
      "Station Road",
      "Rye Close",
      "Oven Yard",
      "North Gate",
      "Orchard Way",
      "Weir Walk",
      "Last House",
      "Code no node explains",
      "Tests",
    ]);
    await expect(
      page.getByRole("button", { name: "Approve", exact: true })
    ).toBeInViewport({ ratio: 1 });
  });
});

test.describe("a scroll picks what's read", () => {
  test("by the wheel, down and back up: each node in turn, the address with it and no step of history, the tree along, the page never back", async ({
    page,
  }) => {
    await read(page);
    const { steps } = await stands(page);
    const down = await watched(page, async () => {
      await wheel(page, 130, 90);
      await rest(page);
    });
    const order = await page
      .locator(".flowpane .onerow:not(.same) .onename")
      .allTextContents();
    const places = down.picks.map((x) => order.indexOf(x));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(down.picks.length).toBeGreaterThan(15);
    expect(down.moves.filter((y) => y > 1)).toEqual([]);
    const at = await stands(page);
    expect(at.row).toBe(at.node);
    expect(at.steps).toBe(steps);
    expect(at.hash).not.toBe(AGAIN);
    // Reloaded, it's there again, to the pixel
    await page.reload();
    await page.locator(".blk .says").first().waitFor();
    await rest(page);
    const again = await stands(page);
    expect(again).toMatchObject({ row: at.row, hash: at.hash });
    expect(Math.abs(again.y! - at.y!)).toBeLessThanOrEqual(1);
    const up = await watched(page, async () => {
      await wheel(page, 160, -90);
      await rest(page);
    });
    const back = up.picks.map((x) => order.indexOf(x));
    expect(back).toEqual([...back].sort((a, b) => b - a));
    expect((await stands(page)).row).toBe("an order");
    expect(up.moves.filter((y) => y < -1)).toEqual([]);
  });

  test("in slow frames, whose timers run before what waits for the paint, what a scroll picked stays picked", async ({
    page,
  }) => {
    // Every timer known, so a scroll can run those a frame of 200 ms would have left due
    await page.addInitScript(() => {
      const [set, clear] = [window.setTimeout, window.clearTimeout];
      const waits = new Map<number, { due: number; run: () => void }>();
      Object.assign(window, {
        clearTimeout: (id?: number) => {
          waits.delete(id!);
          clear(id);
        },
        late: () => {
          const by = performance.now() + 200;
          // Those there now: not what they start in turn
          const now = [...waits];
          for (const [id, { due, run }] of now) {
            if (due <= by) {
              clear(id);
              run();
            }
          }
        },
        setTimeout: (fn: () => void, ms = 0, ...rest: []) => {
          const run = () => {
            waits.delete(id);
            fn(...rest);
          };
          const id = set(run, ms);
          waits.set(id, { due: performance.now() + ms, run });
          return id;
        },
      });
    });
    await read(page);
    // What each scroll picked, against what the next one finds
    await page.locator(".chgpane").evaluate((el) => {
      const { late } = window as unknown as { late: () => void };
      const pick = () =>
        document.querySelector(".onerow.sel .onename")!.textContent;
      const out = { picks: [pick()], back: [] as string[] };
      Object.assign(window, { slow: out });
      document.addEventListener(
        "scroll",
        () => {
          if (pick() !== out.picks.at(-1)) {
            out.back.push(`${out.picks.at(-1)}, then ${pick()}`);
          }
        },
        true
      );
      el.addEventListener("scroll", () => {
        if (pick() !== out.picks.at(-1)) {
          out.picks.push(pick());
          late();
        }
      });
    });
    await wheel(page, 20);
    await rest(page);
    const { picks, back } = await page.evaluate(
      () =>
        (window as unknown as { slow: { picks: string[]; back: string[] } })
          .slow
    );
    expect(picks.length).toBeGreaterThan(4);
    expect(back).toEqual([]);
    expect((await stands(page)).row).toBe(picks.at(-1));
  });

  test("the tree's camera keeps what's read in sight, however the page is scrolled: the scrollbar, the keys, the find", async ({
    page,
  }) => {
    await read(page);
    const pane = page.locator(".chgpane");
    const inSight = async (how: string) => {
      const at = await stands(page);
      expect(at.row, how).toBe(at.node);
      expect(at.down!, how).toBeGreaterThan(0.05);
      expect(at.down!, how).toBeLessThan(0.95);
      return at;
    };
    // As the scrollbar's drag scrolls it, which a headless browser doesn't show: with no wheel and no key, far into what isn't drawn yet
    await pane.evaluate(async (el) => {
      for (let i = 1; i <= 8; i++) {
        el.scrollTop = i * 700;
        await new Promise((done) => {
          requestAnimationFrame(done);
        });
      }
    });
    await rest(page);
    const dragged = await inSight("dragged");
    expect(dragged.top).toBeGreaterThan(1000);
    await expect(page.locator(".room").first()).not.toBeInViewport();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("ArrowUp");
      await page.waitForTimeout(40);
    }
    await rest(page);
    const keyed = await inSight("the arrows");
    expect(keyed.top).toBeLessThan(dragged.top);
    await page.keyboard.press("Control+KeyF");
    await page.keyboard.type("dayAfter(day)");
    await page.keyboard.press("Enter");
    await rest(page, 1200);
    expect((await inSight("the find")).row).toBe("what each asks");
    await expect(page.locator(".fd-on")).toBeInViewport();
    // Read on from there, it goes from there
    await page.keyboard.press("Escape");
    await wheel(page, 1, 60);
    await rest(page);
    expect((await inSight("on from the find")).row).toBe("what each asks");
  });

  test("among the cards, it's a card that's read; Space marks what's lit, and that alone", async ({
    page,
  }) => {
    await read(page);
    const checked = () =>
      page.locator(".flowpane .onerow.done .onename").allTextContents();
    await row(page, "1. placed").click();
    await rest(page);
    await wheel(page, 4, 90);
    await rest(page);
    const at = await stands(page);
    expect(at.row).toBe(at.node);
    // The line down its side is as long as what Space marks
    const lit = await page
      .locator(".blk[data-on] .onetitle :is(h2, h3) > span:first-child")
      .allTextContents();
    expect(lit).toEqual([at.row]);
    await page.keyboard.press("Space");
    await rest(page);
    expect(await checked()).toEqual([at.row]);
    await page.keyboard.press("Control+KeyZ");
    await rest(page);
    expect(await checked()).toEqual([]);
    await row(page, "Mill Lane").click();
    await rest(page);
    await page.keyboard.press("KeyD");
    await rest(page);
    await wheel(page, 5, 90);
    await rest(page);
    // On from a title, where the wheel left it there
    const card = page.locator(".chg.sel");
    for (let i = 0; i < 6 && !(await card.count()); i++) {
      await wheel(page, 1, 60);
      await rest(page, 300);
    }
    await expect(card).toHaveCount(1);
    await expect(card).toBeInViewport();
    const path = await card.locator(".fp").getAttribute("title");
    await page.keyboard.press("Space");
    await rest(page);
    await expect(
      page.locator(".chg.done", { hasText: path!.split("/").pop()! })
    ).toHaveCount(1);
    expect(await page.locator(".chg.done").count()).toBe(1);
  });
});

test("a flow starts under a line of its own, a node in it apart", async ({
  page,
}) => {
  await read(page);
  const over = (name: string) =>
    page
      .locator(".blk:not(.code)", { hasText: name })
      .first()
      .evaluate((el) => {
        const title = el.querySelector(".onetitle")!.getBoundingClientRect();
        const before = el.previousElementSibling?.lastElementChild;
        return {
          room: Math.round(
            title.top - (before?.getBoundingClientRect().bottom ?? 0)
          ),
          line: getComputedStyle(el, "::after").content !== "none",
          level: el.querySelector(".onetitle > h2") ? 2 : 3,
        };
      });
  await row(page, "the round").click();
  await rest(page);
  const flow = await over("the round");
  const node = await over("Baker Street");
  expect([flow.line, node.line]).toEqual([true, false]);
  expect(flow.room).toBeGreaterThan(node.room * 1.8);
  expect([flow.level, node.level]).toEqual([2, 3]);
});

test("a change opens at its top the first time, whatever is checked, and after that where it was left, in another tab too", async ({
  page,
  context,
}) => {
  await read(page);
  const own = page.locator(".onetitle .ck").first();
  await own.click();
  await rest(page);
  await page.evaluate(() => localStorage.removeItem("treefy:read"));
  await page.goto("about:blank");
  const url = `/?project=bakehouse${AGAIN}`;
  const { origin } = new URL(process.env.TREEFY_E2E_URL!);
  await page.goto(`${origin}${url}`);
  await expect(page.locator(".onerow.sel")).toContainText("an order");
  await row(page, "Old Bridge").click();
  await rest(page);
  await wheel(page, 1, 50);
  await rest(page, 900);
  const was = await stands(page);
  await page.goto("about:blank");
  // Another tab of the same browser, let in by its own link
  const other = await context.newPage();
  await other.goto(process.env.TREEFY_E2E_URL!);
  await other.waitForFunction(() => history.state?.project);
  await other.goto(`${origin}${url}`);
  await other.locator(".blk[data-on]").first().waitFor();
  await rest(other);
  const at = await stands(other);
  expect([at.row, at.y]).toEqual([was.row, was.y]);
});

test.describe("what you read stays where it is", () => {
  test("a card checked or folded over it, lines opened over it, colors come late, what was never drawn drawn over it", async ({
    page,
  }) => {
    await read(page);
    // Read to a long card's end, it's checked by its own check: what's under it stays
    await row(page, "Old Bridge").click();
    await rest(page);
    await wheel(page, 4, 100);
    await rest(page);
    const card = page.locator(".chg", { hasText: "old-bridge.ts" }).first();
    expect(
      await strays(page, ".blk h3", "Church Hill", async () => {
        await card.locator(".ck").click();
        await rest(page, 900);
      })
    ).toBeLessThanOrEqual(1);
    // Opened and folded by hand
    await card.locator(".ch .fp").click();
    await rest(page);
    await row(page, "Old Bridge").click();
    await rest(page);
    await wheel(page, 4, 100);
    await rest(page);
    expect(
      await strays(page, ".blk h3", "Church Hill", async () => {
        await card.locator(".ch .fp").click();
        await rest(page, 900);
      })
    ).toBeLessThanOrEqual(1);
    // The lines over a change, opened by the mouse and by its key
    for (const how of ["the mouse", "its key"]) {
      await page.reload();
      await row(page, "1. placed").click();
      await rest(page);
      const placed = page.locator(".chg", { hasText: "place.ts" }).first();
      expect(
        await strays(page, ".chg .cl", "now.getHours()", async () => {
          await (how === "the mouse"
            ? placed.locator(".cmore").first().click()
            : page.keyboard.press("Alt+Shift+KeyW"));
          await expect(
            placed.locator(".cl", { hasText: "CLOSES = 22" })
          ).toBeVisible();
          await rest(page);
        }),
        how
      ).toBeLessThanOrEqual(1);
    }
    // Up into what was never drawn: line by line it goes one way, no further than the wheel says
    await page.reload();
    await row(page, "Rye Close").click();
    await rest(page);
    expect(
      await strays(page, ".chg .cl", "rideRyeClose", () => rest(page, 1200))
    ).toBeLessThanOrEqual(1);
    const steps = await page.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const pane = document.querySelector(".chgpane")!;
          const out: number[] = [];
          let n = 0;
          const step = () => {
            const r = pane.getBoundingClientRect();
            const el = document
              .elementFromPoint(r.left + 300, r.top + 400)!
              .closest(".cl, .onetitle, .ch, .says")!;
            const was = el?.getBoundingClientRect().top;
            pane.scrollBy(0, -60);
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                if (el) {
                  out.push(el.getBoundingClientRect().top - was);
                }
                n += 1;
                if (n < 80) {
                  step();
                } else {
                  done(out);
                }
              })
            );
          };
          step();
        })
    );
    expect(steps.length).toBeGreaterThan(60);
    for (const by of steps) {
      expect(Math.abs(by - 60)).toBeLessThanOrEqual(1);
    }
  });

  test("on a machine that stalls as a card folds over it, till the fold is over", async ({
    page,
  }) => {
    await read(page);
    await row(page, "Old Bridge").click();
    await rest(page);
    await wheel(page, 4, 100);
    await rest(page);
    const card = page.locator(".chg", { hasText: "old-bridge.ts" }).first();
    // Half a second with no frame, as the fold sets off
    await card.evaluate((el) =>
      el.querySelector(".ch")!.addEventListener(
        "click",
        () =>
          requestAnimationFrame(() => {
            const end = performance.now() + 500;
            while (performance.now() < end) {
              // the page's own work
            }
          }),
        { once: true }
      )
    );
    expect(
      await strays(page, ".blk h3", "Church Hill", async () => {
        await card.locator(".ch .fp").click();
        await rest(page, 900);
      })
    ).toBeLessThanOrEqual(1);
  });

  test("its end is its end before it's drawn too; and in the middle of a card, what grows over the line read moves it no more than what grows over the card", async ({
    page,
  }) => {
    await read(page);
    // As the End key and the scrollbar go: what isn't drawn yet has its room
    await page.locator(".chgpane").evaluate((pane) => {
      pane.scrollTop = pane.scrollHeight;
    });
    await rest(page);
    await expect(page.locator(".oneend")).toBeInViewport();
    expect((await stands(page)).row).toBe("Tests");
    await row(page, "Church Hill").click();
    await rest(page);
    await wheel(page, 3, 120);
    await rest(page);
    for (const over of [".chg .cl", ".chg", ".blk"]) {
      const by = await page.evaluate(async (over) => {
        const pane = document
          .querySelector(".chgpane")!
          .getBoundingClientRect();
        const line = document
          .elementFromPoint(pane.left + 400, pane.top + 300)!
          .closest(".cl")!;
        const was = line.getBoundingClientRect().top;
        const more = document.createElement("div");
        more.style.height = "50px";
        const first =
          over === ".chg .cl"
            ? line.parentElement!.firstElementChild!
            : line.closest(over)!;
        first.before(more);
        for (let i = 0; i < 3; i++) {
          await new Promise(requestAnimationFrame);
        }
        const now = line.getBoundingClientRect().top;
        more.remove();
        return [first.getBoundingClientRect().top < pane.top, now - was];
      }, over);
      expect(by[0], over).toBe(true);
      expect(Math.abs(by[1] as number), over).toBeLessThanOrEqual(1);
      await rest(page, 200);
    }
  });

  test("your agent commits, more over it and under it: the line stays, and so does the pick", async ({
    page,
  }) => {
    await read(page);
    await row(page, "Church Hill").click();
    await rest(page);
    await wheel(page, 2, 40);
    await rest(page);
    const was = await stands(page);
    let undo = () => {};
    const more = (text: string) =>
      `${text}\n// proved\n// twice\nexport const more = 1;\n`;
    try {
      expect(
        await strays(page, ".chg .cl", "rideChurchHill", async () => {
          undo = commits({
            "src/orders/again.ts": more,
            "src/round/mill-lane.ts": more,
            "src/round/old-bridge.ts": more,
            "src/round/weir-walk.ts": more,
          });
          await expect(
            page.locator(".oneread .cl", { hasText: "// proved" }).first()
          ).toBeAttached({ timeout: 20_000 });
          await rest(page);
        })
      ).toBeLessThanOrEqual(1);
      expect(await stands(page)).toMatchObject({
        row: was.row,
        node: was.node,
      });
    } finally {
      undo();
    }
  });
});

test.describe("since your last check: one switch for the three views (ADR-158)", () => {
  const since = (page: Page) =>
    page.getByRole("button", { name: "Since your last check" });
  const names = (page: Page) =>
    page
      .locator(".onetitle :is(h2, h3, h4) > span:first-child")
      .allTextContents();
  /** All of the change checked, as you had it before your agent's next commit. */
  const checked = async (page: Page) => {
    await read(page);
    await page.getByRole("button", { name: "Check all" }).click();
    await rest(page);
    // What must be read is checked by its own check
    const left = page.locator(".flowpane .onerow:not(.bare) .ck:not(.done)");
    while (await left.count()) {
      await left.first().click();
      await rest(page, 300);
    }
    await expect(page.locator(".ccount .num")).toHaveText("25/25");
    await expect(since(page)).toHaveCount(0);
  };
  const again = async (page: Page) => {
    await page.reload();
    await page.locator(".blk").first().waitFor();
    await rest(page, 900);
  };

  test("on as you come to it: what moved in what you checked, and what you never did; nothing else, nothing hidden that you haven't read", async ({
    page,
  }) => {
    await checked(page);
    const undo = commits({
      "src/orders/again.ts": (t) =>
        t.replace(
          "export function again",
          "// Asked twice\nexport function again"
        ),
      "docs/orders.md": (t) =>
        t.replace("a day more, and its words", "two days more, and its words"),
    });
    try {
      await again(page);
      await expect(since(page)).toHaveAttribute("aria-pressed", "true");
      // The count stays the whole change's
      await expect(page.locator(".ccount .num")).toHaveText("23/25");
      expect(await names(page)).toEqual(
        expect.arrayContaining(["what each asks", "of a cake"])
      );
      expect(await names(page)).not.toContain("its floor");
      const checks = page.locator(".flowpane .onerow:not(.bare) .ck");
      expect(await checks.count()).toBe(2);
      await expect(checks.and(page.locator(".todo"))).toHaveCount(2);
      const card = page.locator(".oneread .chg");
      await expect(card).toHaveCount(1);
      await expect(card.locator(".cl.add .src")).toHaveText(["// Asked twice"]);
      await expect(
        page.locator(".case", { hasText: "of a cake" }).locator("ins")
      ).toHaveText("two days");
      // The rest of the file is a press away, by its own numbers
      await page.keyboard.press("KeyD");
      await page.keyboard.press("Alt+Shift+KeyS");
      await expect(card.locator(".cl").nth(20)).toBeVisible();

      // Off and on again, by its key: all of the change, the node read where it was
      await row(page, "of a cake").click();
      await rest(page);
      await wheel(page, 1, -40);
      await rest(page);
      const was = await stands(page);
      await page.keyboard.press("Shift+KeyQ");
      await rest(page);
      await expect(since(page)).toHaveAttribute("aria-pressed", "false");
      expect(await names(page)).toContain("3. changed");
      const whole = await stands(page);
      expect([whole.row, whole.node]).toEqual([was.row, was.node]);
      expect(Math.abs(whole.y! - was.y!)).toBeLessThanOrEqual(1);
      await page.keyboard.press("Shift+KeyQ");
      await rest(page);
      const back = await stands(page);
      expect([back.row, back.node]).toEqual([was.row, was.node]);
      expect(Math.abs(back.y! - was.y!)).toBeLessThanOrEqual(1);

      // One that's old to you gives way to the nearest that isn't
      await page.keyboard.press("Shift+KeyQ");
      await row(page, "its floor").click();
      await rest(page);
      await page.keyboard.press("Shift+KeyQ");
      await rest(page);
      expect((await stands(page)).row).toBe("of a cake");

      // A line as you left it, found: all of its change is there again, the line in sight
      await page.keyboard.press("Control+KeyF");
      await page.keyboard.type("says something new each time");
      await page.keyboard.press("Enter");
      await expect(page.locator(".cl.fd-on .src")).toContainText(
        "says something new each time"
      );
      await expect(page.locator(".cl.fd-on")).toBeInViewport();
      await expect(since(page)).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Shift+KeyQ");
      await rest(page);

      // Asked for by an address, it brings all of the change back
      await page.evaluate(() => {
        location.hash =
          "#review?entry=branch%3Awt%2Forder-again&file=src%2Fbake%2Foven.ts&hunk=0";
      });
      await rest(page);
      await expect(since(page)).toHaveAttribute("aria-pressed", "false");
      await expect(page.locator(".chg.sel .fp")).toHaveAttribute(
        "title",
        "src/bake/oven.ts"
      );
    } finally {
      undo();
    }
  });

  test("a commit that lands on a doc half read brings no switch; on one read whole, what it adds does", async ({
    page,
  }) => {
    const more = {
      "docs/round.md": (t: string) =>
        t.replace("└── Last House", "├── New Mews → by foot\n└── Last House"),
    };
    await read(page);
    await row(page, "Mill Lane").locator(".ck").click();
    await expect(row(page, "Mill Lane").locator(".ck")).toHaveClass(/done/);
    let undo = commits(more);
    try {
      await again(page);
      await expect(row(page, "New Mews")).toHaveCount(1);
      await expect(since(page)).toHaveCount(0);
      undo();
      await checked(page);
      undo = commits(more);
      await again(page);
      await expect(since(page)).toHaveAttribute("aria-pressed", "true");
      expect(await names(page)).toEqual(["the round", "New Mews"]);
    } finally {
      undo();
    }
  });

  test("a new file alone brings the switch once you've given a verdict, and not before", async ({
    page,
  }) => {
    const added = () => {
      const at = join(process.env.TREEFY_E2E_BAKEHOUSE!, "src/ferment.ts");
      writeFileSync(at, "export const HOURS = 12;\n");
      return commits({});
    };
    await checked(page);
    let undo = added();
    try {
      await again(page);
      await expect(page.locator(".ccount .num")).toHaveText("25/26");
      await expect(since(page)).toHaveCount(0);
      undo();
      await again(page);
      await expect(page.locator(".ccount .num")).toHaveText("25/25");
      await page.keyboard.press("KeyR");
      await expect(page.locator(".csaid")).toHaveText("Approved");
      undo = added();
      await again(page);
      await expect(since(page)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".oneread .chg .fp")).toHaveText([
        "src/ferment.ts",
      ]);
    } finally {
      undo();
    }
  });

  test("its state is one for Review, Diff and the Wizard; what you check there stays till you turn it", async ({
    page,
  }) => {
    await checked(page);
    const undo = commits({
      "src/orders/again.ts": (t) =>
        t.replace(
          "export function again",
          "// Asked twice\nexport function again"
        ),
    });
    try {
      await again(page);
      await page.keyboard.press("4");
      await expect(since(page)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".diffpanes .chg")).toHaveCount(1);
      await page.keyboard.press("3");
      await expect(since(page)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".wli")).toHaveCount(1);
      await expect(page.locator(".wcard .chg .cl.add .src")).toHaveText([
        "// Asked twice",
      ]);
      await page.keyboard.press("Shift+KeyQ");
      await expect(page.locator(".wli").nth(5)).toBeVisible();
      await page.keyboard.press("4");
      await expect(since(page)).toHaveAttribute("aria-pressed", "false");
      await expect(page.locator(".diffpanes .chg").nth(10)).toBeAttached();
      await page.keyboard.press("Shift+KeyQ");
      const card = page.locator(".diffpanes .chg");
      await expect(card).toHaveCount(1);
      // Checked now, it's there still, folded; turned off and on, it's out: your last check was this one
      await card.locator(".ch .ck").click();
      await rest(page);
      await expect(card).toHaveCount(1);
      await page.keyboard.press("Shift+KeyQ");
      await page.keyboard.press("Shift+KeyQ");
      await expect(page.locator(".diffpanes")).toContainText(
        "Nothing new to you"
      );
      await page
        .getByRole("button", { name: "Show all of the change" })
        .click();
      await expect(card.nth(10)).toBeAttached();
    } finally {
      undo();
    }
  });

  test("what moves while you read turns nothing: the switch comes, off; and unchecking all starts the review afresh", async ({
    page,
  }) => {
    await checked(page);
    let undo = () => {};
    try {
      const before = await names(page);
      undo = commits({
        "src/orders/again.ts": (t) =>
          t.replace(
            "export function again",
            "// Asked twice\nexport function again"
          ),
      });
      await expect(since(page)).toHaveAttribute("aria-pressed", "false", {
        timeout: 20_000,
      });
      expect(await names(page)).toEqual(before);
      // Taken back, it's all as it was, the switch too
      await page.keyboard.press("Shift+KeyQ");
      await expect(since(page)).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Uncheck all" }).click();
      await rest(page);
      await expect(since(page)).toHaveCount(0);
      await page.keyboard.press("Control+KeyZ");
      await rest(page);
      await expect(page.locator(".ccount .num")).toHaveText("24/25");
      await expect(since(page)).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Uncheck all" }).click();
      await rest(page);
      await expect(page.locator(".ccount .num")).toHaveText("0/25");
      await expect(since(page)).toHaveCount(0);
      // And after it, nothing is of an earlier check
      await again(page);
      await expect(since(page)).toHaveCount(0);
      await expect(
        page.locator(".chg", { hasText: "again.ts" }).first()
      ).not.toContainText("since your check");
    } finally {
      undo();
    }
  });
});

test.describe("an algorithm is read whole, beside its code (ADR-164)", () => {
  /** The till counted another way, on a branch whose cases name their part of the code, or not. */
  const till = async (page: Page, view: string, named = false) => {
    await read(page);
    await page.goto(
      `/?project=bakehouse#${view}?entry=branch%3Awt%2Ftill${named ? "-named" : ""}`.replace(
        /^/,
        new URL(process.env.TREEFY_E2E_URL!).origin
      )
    );
    await page.locator(".algoc .cl").first().waitFor();
    await rest(page);
  };
  /** What's lit of the code: the lines' numbers, the first and the last, and whether the first is in sight. */
  const lit = (page: Page) =>
    page.evaluate(() => {
      const all = [
        ...document.querySelectorAll<HTMLElement>(".algoc .cl.mine"),
      ];
      const pane = document
        .querySelector(".chgpane, .wmain")!
        .getBoundingClientRect();
      const r = all[0]?.getBoundingClientRect();
      return {
        case: document.querySelector(".case[data-on] h4 > span")?.textContent,
        lines: [all[0]?.dataset.line, all.at(-1)?.dataset.line],
        seen: !!r && r.top > pane.top && r.bottom < pane.bottom,
      };
    });

  test("its cases and its whole function stand together; a case that names no part lights nothing and moves nothing; a check of it is of all of it", async ({
    page,
  }) => {
    await till(page, "review");
    const algo = page.locator(".algo");
    await expect(algo).toHaveCount(1);
    await expect(algo.locator(".case h4 > span:first-child")).toHaveText([
      "a coin bent",
      "a note torn",
      "a button",
      "from abroad",
      "short",
      "still short",
    ]);
    await expect(page.locator(".oneread .chg")).toHaveCount(1);
    // First line to last, what no change is in too
    const src = algo.locator(".cl .src");
    await expect(src.first()).toHaveText(/^\/\*\* What came in/);
    await expect(algo.locator('.cl[data-line="52"]')).toContainText("drawer");
    const { top } = await stands(page);
    for (const name of ["a note torn", "a button", "short"]) {
      await page.keyboard.press("KeyS");
      await rest(page, 400);
      expect(await stands(page)).toMatchObject({ row: name, node: name, top });
      expect((await lit(page)).lines).toEqual([undefined, undefined]);
    }
    await row(page, "counted").click();
    await rest(page);
    await page.keyboard.press("Space");
    await rest(page);
    await expect(page.locator(".ccount .num")).toHaveText("2/2");
    await expect(algo.locator(".case .ck.done")).toHaveCount(3);
    await expect(algo.locator(".cl")).toHaveCount(0);
    // Its code checked alone, it stays till its cases are read
    await page.keyboard.press("Control+KeyZ");
    await rest(page);
    // Every change of its card, whatever the tree unfolded since it was drawn
    await page.locator(".flowpane .onerow.same").first().click();
    await rest(page);
    await algo.locator(".ch .ck").click();
    await rest(page);
    await expect(algo.locator(".chg")).toHaveClass(/done/);
    await expect(src.first()).toBeVisible();
  });

  test("its function is there though its nodes' changes are in another file, its changes lit though a node before it has them; and S never goes back up the page", async ({
    page,
  }) => {
    await read(page);
    const made = (path: string, turn: (text: string) => string) => {
      const at = join(process.env.TREEFY_E2E_BAKEHOUSE!, path);
      writeFileSync(at, turn(readFileSync(at, "utf-8")));
    };
    try {
      git("checkout", "-q", "-B", "wt/till-apart", "main");
      made("docs/till.md", (t) =>
        t
          .replace("```tree\n", "```tree\nLegend: ① must read\n")
          .replace(
            "coins → by their size",
            "① coins → by their weight → src/till/count.ts#count"
          )
          .replace("by their face", "by their back → src/till/count.ts#count")
          .replace("weighed, not measured", "weighed twice")
          .replace("goes to the cat", "goes to the dog")
          .replace("kept apart", "kept apart, in a tin")
          .replace(
            "│   └── short → the rider is asked, kindly\n│       └── still short → the baker pays",
            [
              "│   ├── short → asked, once → src/till/people.ts#ask",
              "│   │     it says so in src/till/tin.ts",
              "│   │   ├── the rider → up to what's in the bag",
              "│   │   └── anyone else → has nothing",
              "│   └── nothing left → the baker pays",
            ].join("\n")
          )
      );
      made("src/till/count.ts", (t) =>
        t.replace("let sum = 0;", "let sum = 1;")
      );
      writeFileSync(
        join(process.env.TREEFY_E2E_BAKEHOUSE!, "src/till/tin.ts"),
        "export const TIN = 1;\n"
      );
      git("add", "-A");
      git("commit", "-qam", "feat: the till, weighed");
      git("checkout", "-q", "main");
      await page.goto(
        `${new URL(process.env.TREEFY_E2E_URL!).origin}/?project=bakehouse#review?entry=branch%3Awt%2Ftill-apart`
      );
      await page.reload();
      await page.locator(".algoc .cl").first().waitFor();
      await rest(page);
      // Its change is the coins', before it: here too, and checked in either
      const [counted, short] = [0, 1].map((i) => page.locator(".algo").nth(i));
      await expect(
        page.locator(".blk.code .cl.add", { hasText: "let sum = 1;" })
      ).toHaveCount(1);
      await expect(
        counted!.locator(".cl.add", { hasText: "let sum = 1;" })
      ).toHaveCount(1);
      await expect(counted!.locator(".onehint")).toHaveCount(0);
      // Its function first, unchanged, then what its words name
      await expect(short!.locator(".algoc .fp")).toHaveText([
        "src/till/people.ts",
        "src/till/tin.ts",
      ]);
      const names: (string | undefined)[] = [];
      let last = -1;
      for (;;) {
        const { row: name, top } = await stands(page);
        if (names.at(-1) === name) {
          break;
        }
        names.push(name);
        expect(top, name).toBeGreaterThanOrEqual(last);
        last = top;
        await page.keyboard.press("KeyS");
        await rest(page, 500);
      }
      expect(names).toEqual([
        "the till",
        "coins",
        "counted",
        "a coin bent",
        "from abroad",
        "nothing left",
        "short",
        "the rider",
        "anyone else",
        "still short",
        "notes",
      ]);
      await counted!.locator(".ch .ck").click();
      await rest(page);
      await expect(page.locator(".blk.code .chg").first()).toHaveClass(/done/);

      // In the Wizard, a step whose code another reads says which, a press away
      await page.keyboard.press("3");
      const step = page.locator(".wi.on .wt");
      await page.locator(".wi", { hasText: /notes$/ }).click();
      const notes = page.locator(".wcard");
      await expect(notes.locator(".chg[data-hunk]")).toHaveCount(0);
      await expect(notes.locator(".onehint")).toHaveText(
        "Its change is read under coins."
      );
      await notes.locator(".hereref", { hasText: "coins" }).click();
      await expect(step).toHaveText("coins");
      const card = page.locator(".wmain .chg.sel[data-hunk]");
      await expect(card.locator(".fp")).toHaveText("src/till/count.ts");
      await expect(card.locator(".ch")).toBeInViewport();
    } finally {
      git("checkout", "-q", "main");
      git("branch", "-qD", "wt/till-apart");
    }
  });

  for (const [view, width] of [
    ["review", 1920],
    ["review", 1024],
    ["wizard", 1440],
  ] as const) {
    test(`a case that names its part lights its lines and brings them into view, and a line knows its case: ${view}, ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 700 });
      await till(page, view, true);
      const of = (name: string) =>
        page.locator(".case", {
          has: page.locator("h4 > span", { hasText: new RegExp(`^${name}$`) }),
        });
      if (view === "wizard") {
        // One step for all of them
        await expect(page.locator(".wli")).toHaveCount(1);
      }
      // Beside the code in Review where there's room; in the Wizard over it, which has the whole width (ADR-170)
      const [words, code] = [
        (await page.locator(".case").first().boundingBox())!,
        (await page.locator(".algoc").boundingBox())!,
      ];
      expect(words.x + words.width <= code.x).toBe(width === 1920);
      if (view === "wizard") {
        expect(code.width).toBe(
          (await page.locator(".wctx").boundingBox())!.width
        );
      }
      for (const [name, lines] of [
        ["short", ["59", "65"]],
        ["a button", ["25", "28"]],
        ["from abroad", ["37", "40"]],
      ] as const) {
        await (
          view === "review" ? row(page, name) : of(name).locator("h4")
        ).click();
        await rest(page);
        expect(await lit(page), name).toMatchObject({ case: name, seen: true });
        expect((await lit(page)).lines[0], name).toBe(lines[0]);
        await expect(of(name)).toBeInViewport();
        // With the pointer on its lines too, which lights it
        await page.locator(".algoc .cl.mine .src").first().hover();
        await expect(of(name)).toHaveClass(/lit/);
        await expect(of(name)).toBeInViewport();
      }
      // The other way: a press on a line picks the case it's of
      await page.locator('.algoc .cl[data-line="29"] .src').click();
      await rest(page, 400);
      expect(await lit(page)).toMatchObject({
        case: "a coin bent",
        lines: ["29", "32"],
      });
      if (view === "wizard") {
        // From the whole tree, a case is picked in its algorithm's step
        await page.keyboard.press("KeyX");
        const row = page.locator(".wholetree .onerow.sel");
        for (let i = 0; i < 12; i++) {
          if ((await row.textContent())!.includes("from abroad")) {
            break;
          }
          await page.keyboard.press("KeyS");
        }
        await page.keyboard.press("KeyD");
        await rest(page);
        expect(await lit(page)).toMatchObject({
          case: "from abroad",
          seen: true,
        });
      }
    });
  }
});

test("the page folds with the tree, and a node the change leaves alone is on it once it's picked", async ({
  page,
}) => {
  await read(page);
  const titles = () => page.locator(".onetitle").allTextContents();
  await row(page, "what each asks").click();
  await rest(page);
  await page.keyboard.press("Shift+Space");
  await rest(page);
  expect(await titles()).not.toContain("of a loafnew");
  await expect(page.locator(".blk[data-on]").first()).toContainText(
    "4 nodes folded away under it"
  );
  await page.getByRole("button", { name: "Unfold", exact: true }).click();
  await rest(page);
  expect(await titles()).toContain("of a loafnew");
  expect(await titles()).not.toContain("2. paid");
  await row(page, "2. paid").click();
  await rest(page);
  const paid = page.locator(".blk[data-on]", { hasText: "2. paid" });
  await expect(paid).toContainText("never kept by us");
  expect(await stands(page)).toMatchObject({ row: "2. paid", node: "2. paid" });
});

test("a tree too deep for its side comes to the pick sideways, and goes home with it", async ({
  page,
}) => {
  await read(page);
  // The line between the two dragged, the tree's side narrow
  const line = (await page.locator(".sideline").first().boundingBox())!;
  await page.mouse.move(line.x, line.y + 300);
  await page.mouse.down();
  await page.mouse.move(250, line.y + 300, { steps: 6 });
  await page.mouse.up();
  const left = () => page.locator(".flowpane").evaluate((el) => el.scrollLeft);
  await row(page, "its scent").evaluate((el) => (el as HTMLElement).click());
  await rest(page);
  await page.keyboard.press("KeyS");
  await rest(page);
  expect(await left()).toBeGreaterThan(20);
  const words = page.locator(".onerow.sel .onename");
  await expect(words).toHaveText("the memory of it");
  const clear = await page.evaluate(() => {
    const [words, side] = [".onename", ".oneside"].map((s) =>
      document.querySelector(`.onerow.sel ${s}`)!.getBoundingClientRect()
    );
    const pane = document.querySelector(".flowpane")!.getBoundingClientRect();
    return (
      words!.left >= pane.left &&
      words!.right <= side!.left + 1 &&
      side!.right <= pane.right + 1
    );
  });
  expect(clear).toBe(true);
  await page.keyboard.press("KeyS");
  await rest(page);
  expect(await left()).toBe(0);
});

test("a stack's names never lie under the header's buttons: with no room for them, by the window or the app's size, the change alone, the rest behind their number, each a press away", async ({
  page,
}) => {
  await read(page);
  const chain = page.locator(".chead .chain");
  for (const [width, scale, folded] of [
    [1100, 1.2, false],
    [1440, 1, false],
    [390, 1, true],
    [1100, 1.4, true],
    [901, 1.2, true],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate((scale) => {
      const kept = JSON.parse(localStorage.getItem("treefy:settings")!);
      localStorage.setItem(
        "treefy:settings",
        JSON.stringify({ ...kept, scale })
      );
    }, scale);
    await page.reload();
    await page.locator(".blk .says").first().waitFor({ state: "attached" });
    for (const [key, view] of [
      ["4", "Diff"],
      ["2", "Review"],
    ] as const) {
      await page.keyboard.press(key);
      await expect(page.locator(".tab[aria-current]")).toContainText(view);
      const at = `${view}, ${width}px at ${scale * 100}%`;
      await expect(chain.locator(".chn-more.narrow"), at).toBeVisible({
        visible: folded,
      });
      await expect(chain.locator(".chn-l").first(), at).toBeVisible({
        visible: !folded,
      });
      const [ends, starts] = await page.locator(".chead").evaluate((head) => {
        const edges = (css: string, side: "left" | "right") =>
          [...head.querySelectorAll(css)]
            .map((x) => x.getBoundingClientRect())
            .flatMap((r) => (r.width ? [r[side]] : []));
        return [
          Math.max(...edges(".chain > *", "right")),
          Math.min(...edges(":scope > :not(.chain, .spacer)", "left")),
        ] as const;
      });
      expect(ends, at).toBeLessThanOrEqual(starts);
      await expect(chain.locator(".chn-here b"), at).toBeInViewport();
    }
  }
  // On a phone, with a quiet line in the header and its press: what the change is ends before it, cut
  await page.setViewportSize({ width: 390, height: 800 });
  await page.keyboard.press("4");
  await expect(page.locator(".tab[aria-current]")).toContainText("Diff");
  for (const said of ["Show", "Try again"]) {
    const over = await page.locator(".chead").evaluate((head, text) => {
      const line = document.createElement("span");
      line.className = "cstale";
      line.innerHTML = `<svg width="14" height="14"></svg><button class="linkish">${text}</button>`;
      head.querySelector(".ccount")!.before(line);
      const starts = line.getBoundingClientRect().left;
      const here = head.querySelector(".chn-here")!;
      const cut = getComputedStyle(here).overflowX !== "visible";
      const drawn = cut ? [here] : [here, ...here.querySelectorAll("*")];
      const ends = drawn.map((x) => x.getBoundingClientRect().right);
      line.remove();
      return Math.max(...ends) - starts;
    }, said);
    expect(over, said).toBeLessThanOrEqual(0);
  }
  await page.keyboard.press("2");
  await chain.locator(".chn-more.narrow button").first().click();
  await page.locator(".chn-mi", { hasText: "wt/ribbon" }).click();
  await expect(chain.locator(".chn-here")).toContainText("wt/ribbon");
});

for (const [width, height, theme] of [
  [1440, 900, "dark"],
  [1440, 900, "light"],
  [2560, 1300, "dark"],
  [390, 844, "light"],
] as const) {
  test(`${width}px, ${theme}: the page beside its tree, as it looked`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await read(page, {
      hash: "&doc=docs%2Forders.md&node=0.7",
      theme,
    });
    if (width < 900) {
      await page.locator(".onerow.sel").click();
    }
    await rest(page);
    await expect(page.locator(".blk[data-on] h3")).toContainText(
      "5. ordered again"
    );
    await expect(page).toHaveScreenshot(`page-${width}-${theme}.png`);
  });
}
