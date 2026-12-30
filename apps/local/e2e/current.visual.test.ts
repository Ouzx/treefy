import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";

import { open } from "./open";
import { test } from "./test";

// What's on screen is the change as it is, or says it isn't; and nothing moves you from the place you're at

const STEEP = "entry=branch%3Awt%2Fsteep-alarm";
/** Opened on the browser's own clock, as what comes in takes its time. */
const start = (page: Page, hash: string) =>
  open(page, hash, "dark", undefined, undefined, false);
const tab = (page: Page, name: string) =>
  page.locator(".tabs").getByRole("button", { name, exact: true }).click();
const view = (page: Page) =>
  page.evaluate(() => location.hash.slice(1).split("?")[0]);

const REF = "refs/heads/wt/steep-alarm";
const ORIGIN = "refs/remotes/origin/wt/steep-alarm";
const repo = () => join(process.env.TREEFY_E2E_TEAPOT!, "../tea-timer");
const git = (args: string[], env = {}) =>
  String(
    execFileSync("git", ["-C", repo(), ...args], {
      env: {
        ...process.env,
        GIT_AUTHOR_EMAIL: "sample@example.com",
        GIT_AUTHOR_NAME: "Sample",
        GIT_COMMITTER_EMAIL: "sample@example.com",
        GIT_COMMITTER_NAME: "Sample",
        ...env,
      },
    })
  ).trim();
/** Its agent commits a new file on the branch, or on `on`, on top of `from`; no folder has it checked out. */
function commit(path: string, from = REF, on = REF) {
  const index = { GIT_INDEX_FILE: join(repo(), ".git/e2e-index") };
  const text = join(repo(), ".git/e2e-text");
  writeFileSync(text, `export const at = "${path}";\n`);
  const blob = git(["hash-object", "-w", text]);
  git(["read-tree", from], index);
  git(
    ["update-index", "--add", "--cacheinfo", `100644,${blob},${path}`],
    index
  );
  const tree = git(["write-tree"], index);
  git([
    "update-ref",
    on,
    git(["commit-tree", tree, "-p", from, "-m", `feat: ${path}`]),
  ]);
}
let was = "";

test.beforeEach(() => {
  was = git(["rev-parse", REF]);
});

// The next check on this server has the branch as it was
test.afterEach(() => {
  git(["update-ref", REF, was]);
  git(["update-ref", "-d", ORIGIN]);
  for (const x of ["index", "text"]) {
    rmSync(join(repo(), `.git/e2e-${x}`), { force: true });
  }
});

/** Answers each read of the branch's review after a change as `by` says. */
const reread = (page: Page, by: (r: Route, n: number) => unknown) => {
  let n = 0;
  return page.route(
    (u) =>
      u.pathname === "/api/review" &&
      u.searchParams.get("again") === "1" &&
      u.searchParams.get("entry") === "branch:wt/steep-alarm",
    (r) => by(r, ++n) as Promise<void>
  );
};
const fails = (r: Route) =>
  r.fulfill({ json: { error: "git: index.lock is held" }, status: 500 });
const card = (page: Page, path: string) =>
  page.locator(`.chgpane .chg[data-hunk^="${path}"]`);
const approve = (page: Page) =>
  page.locator(".chead").getByRole("button", { name: "Approve" });
const stale = (page: Page) => page.locator(".cstale");

test("a change that can't be read again stays, says since when, takes no verdict, and is read again on a press", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  await expect(stale(page)).toHaveCount(0);
  let sick = true;
  await reread(page, (r) => (sick ? fails(r) : r.continue()));
  commit("src/late.ts");
  await expect(stale(page)).toHaveText(
    /^Not read again since \d\d:\d\d · Try again$/
  );
  await expect(page.locator(".chgpane .chg").first()).toBeVisible();
  await expect(card(page, "src/late.ts")).toHaveCount(0);
  // Twice, as files not read ask for a second press
  await approve(page).click();
  await page.waitForTimeout(400);
  await approve(page).click();
  await expect(page.locator(".toast").last()).toContainText(
    "may have changed since"
  );
  await expect(approve(page)).toHaveAttribute("aria-pressed", "false");
  // The Wizard and Review say it too
  await tab(page, "Review");
  await expect(stale(page)).toBeVisible();
  await tab(page, "Wizard");
  await expect(stale(page)).toBeVisible();
  await tab(page, "Diff");
  sick = false;
  await stale(page).getByRole("button", { name: "Try again" }).click();
  await expect(stale(page)).toHaveCount(0);
  await expect(card(page, "src/late.ts")).toHaveCount(1);
});

test("a branch whose pushed commits aren't all here says how many, on each page", async ({
  page,
}) => {
  // Someone pushed two more to it, fetched and not pulled: this branch never had them
  commit("src/one.ts", REF, ORIGIN);
  commit("src/two.ts", ORIGIN, ORIGIN);
  await start(page, `#diff?${STEEP}`);
  for (const name of ["Diff", "Review", "Wizard"]) {
    await tab(page, name);
    await expect(stale(page)).toHaveText("2 pushed commits aren't here");
  }
  git(["update-ref", REF, ORIGIN]);
  await expect(stale(page)).toHaveCount(0);
});

test("a read that fails once and then works says nothing", async ({ page }) => {
  await start(page, `#diff?${STEEP}`);
  await page.evaluate(() => {
    const seen = window as unknown as { said: number };
    seen.said = 0;
    new MutationObserver(() => {
      seen.said += document.querySelectorAll(".cstale").length;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await reread(page, (r, n) => (n === 1 ? fails(r) : r.continue()));
  commit("src/late.ts");
  await expect(card(page, "src/late.ts")).toHaveCount(1);
  await page.waitForTimeout(2500);
  expect(
    await page.evaluate(() => (window as unknown as { said: number }).said)
  ).toBe(0);
});

test("an older read of a change that comes in last doesn't take the newer one's place", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  let late = () => {};
  const held = new Promise<void>((done) => {
    late = done;
  });
  let first = () => {};
  const read = new Promise<void>((done) => {
    first = done;
  });
  await reread(page, async (r, n) => {
    if (n > 1) {
      return r.continue();
    }
    const response = await r.fetch();
    first();
    await held;
    return r.fulfill({ response });
  });
  commit("src/one.ts");
  await read;
  commit("src/two.ts");
  await expect(card(page, "src/two.ts")).toHaveCount(1);
  late();
  await page.waitForTimeout(700);
  await expect(card(page, "src/two.ts")).toHaveCount(1);
});

test("left right as something new came, the next page takes an approval once there was time to see it", async ({
  page,
}) => {
  await start(page, `#review?${STEEP}`);
  await page.evaluate(() => {
    // The moment it's there, sooner than a hand is
    const count = () => document.querySelector(".ccount .num")?.textContent;
    const had = count();
    const seen = new MutationObserver(() => {
      if (count() !== had) {
        seen.disconnect();
        [...document.querySelectorAll<HTMLElement>(".tabs button")]
          .find((b) => b.textContent === "Diff")!
          .click();
      }
    });
    seen.observe(document.body, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  });
  commit("src/late.ts");
  await expect.poll(() => view(page)).toBe("diff");
  await page.waitForTimeout(2000);
  await approve(page).click();
  await page.waitForTimeout(400);
  await approve(page).click();
  await expect(approve(page)).toHaveAttribute("aria-pressed", "true");
});

test("Go to Diff in the box goes to Diff, a file picked in Review or not; and the box, opened and closed, keeps no page", async ({
  page,
}) => {
  await start(page, `#review?${STEEP}`);
  await page.locator(".chgpane .chg .ch").first().click();
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const seen = window as unknown as { kept: number };
    seen.kept = 0;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(k: string, v: string) {
      seen.kept += k === "treefy:pages" ? 1 : 0;
      set.call(this, k, v);
    };
  });
  const kept = () =>
    page.evaluate(() => (window as unknown as { kept: number }).kept);
  await page.keyboard.press("Control+k");
  await expect(page.locator(".pi").first()).toBeVisible();
  expect(await kept()).toBe(0);
  await page.locator(".pi", { hasText: /^Diff/ }).first().click();
  await expect.poll(() => view(page)).toBe("diff");
  // As its tab goes there: at the file picked
  expect(page.url()).toContain("file=");
  // And again from its row among the recent ones, a file picked still
  await tab(page, "Review");
  await expect.poll(() => view(page)).toBe("review");
  await page.keyboard.press("Control+k");
  await expect(page.locator(".pi").first()).toHaveText(/^Diff/);
  await page.keyboard.press("Enter");
  await expect.poll(() => view(page)).toBe("diff");
});

test("a line on its way into view, by the right-click's menu, lets go once you scroll or pick something else", async ({
  page,
}) => {
  // Its card reads its file for a while yet
  let free = () => {};
  const held = new Promise<void>((done) => {
    free = done;
  });
  await page.route(/\/api\/file\?/, async (r) => {
    await held;
    await r.continue();
  });
  await start(page, `#diff?${STEEP}`);
  const row = page.locator(".chgpane .cl.add[data-line]").last();
  await row.scrollIntoViewIfNeeded();
  await row.click({ button: "right" });
  await page
    .locator(".mmenu")
    .getByRole("button", { name: "Open in Review" })
    .click();
  await expect.poll(() => view(page)).toBe("review");
  await expect(page.locator(".chgpane [data-reading]").first()).toBeVisible();
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, -4000);
  await page.waitForTimeout(200);
  free();
  await expect(page.locator(".chgpane [data-reading]")).toHaveCount(0);
  await page.waitForTimeout(600);
  await expect(page.locator(".cl.flash")).toHaveCount(0);
});

test("Diff lets go of a review once a newer one is drawn, whatever files left it", async ({
  page,
}) => {
  await start(page, `#diff?${STEEP}`);
  await page.evaluate(() => {
    const seen = window as unknown as { reviews: WeakRef<object>[] };
    seen.reviews = [];
    const real = Response.prototype.json;
    Response.prototype.json = async function json() {
      const v = await real.call(this);
      if (v && typeof v === "object" && "flags" in v && "links" in v) {
        seen.reviews.push(new WeakRef(v));
      }
      return v;
    };
  });
  for (let i = 0; i < 6; i++) {
    commit(`src/late${i}.ts`, was);
    await expect(card(page, `src/late${i}.ts`)).toHaveCount(1);
  }
  await page.waitForTimeout(500);
  await page.requestGC();
  const [read, held] = await page.evaluate(() => {
    const { reviews } = window as unknown as { reviews: WeakRef<object>[] };
    return [reviews.length, reviews.filter((r) => r.deref()).length];
  });
  expect(read).toBeGreaterThanOrEqual(6);
  // The one drawn, and the one before it by what the browser still has of its last frame
  expect(held).toBeLessThanOrEqual(3);
});

test("a selection lights its other places on the minimaps, none of them set up again for it", async ({
  page,
}) => {
  await start(page, `#diff?entry=commit%3A${process.env.TREEFY_E2E_TWO}`);
  await expect(page.locator(".minimap.on").first()).toBeVisible();
  const strip = () =>
    page
      .locator(".minimap.on canvas.mm")
      .first()
      .evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await page.waitForTimeout(500);
  const plain = await strip();
  await page.evaluate(() => {
    const seen = window as unknown as { made: number };
    seen.made = 0;
    const Real = window.IntersectionObserver;
    window.IntersectionObserver = class extends Real {
      constructor(...args: ConstructorParameters<typeof Real>) {
        super(...args);
        seen.made++;
      }
    };
  });
  // Its first word, export, which every line has
  await page
    .locator(".chgpane .cl .src")
    .first()
    .dblclick({ position: { x: 20, y: 8 } });
  await expect.poll(strip).not.toBe(plain);
  expect(
    await page.evaluate(() => (window as unknown as { made: number }).made)
  ).toBe(0);
});

test("what you checked and your agent then took out is said on each page till you've seen it, and holds an approval once", async ({
  page,
}) => {
  commit("src/guard.ts");
  await start(page, `#diff?${STEEP}`);
  await card(page, "src/guard.ts").locator(".ch .ck").click();
  await page.waitForTimeout(400);
  await expect(stale(page)).toHaveCount(0);
  git(["update-ref", REF, was]);
  await expect(stale(page)).toHaveText("1 change you checked is gone · Show");
  await expect(card(page, "src/guard.ts")).toHaveCount(0);
  await tab(page, "Review");
  await expect(stale(page)).toBeVisible();
  await tab(page, "Wizard");
  await expect(stale(page)).toBeVisible();
  await page.reload();
  await expect(stale(page)).toBeVisible();
  await tab(page, "Diff");
  await approve(page).click();
  await expect(page.locator(".toast").last()).toContainText(
    "1 change you checked is gone"
  );
  await expect(approve(page)).toHaveAttribute("aria-pressed", "false");
  await stale(page).getByRole("button").click();
  const sheet = page.getByRole("dialog", { name: "Gone since you checked it" });
  await expect(sheet.locator(".fp")).toHaveText("src/guard.ts");
  await expect(sheet.locator(".cl.add .src")).toHaveText(
    'export const at = "src/guard.ts";'
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(stale(page)).toHaveCount(0);
  await page.reload();
  await page.locator(".chgpane .chg").first().waitFor();
  await page.waitForTimeout(800);
  await expect(stale(page)).toHaveCount(0);
});
