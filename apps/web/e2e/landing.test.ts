import { expect, test } from "@playwright/test";

test("the hero plays treefy at work, and each step below it plays on from its start", async ({
  page,
}) => {
  await page.goto("/");
  const stage = page.locator("[data-stage]");
  const scene = stage.locator(".st-scene");
  await expect(stage).toHaveAttribute("data-live", "");
  await expect(stage.getByRole("button", { name: /Pause/u })).toHaveCount(0);
  // Forward, by the pointer
  await stage.getByRole("button", { name: /You review it/u }).click();
  await expect(scene).toHaveAttribute("data-scene", "app");
  await expect(stage.locator('[data-step="app"]')).toHaveClass(/\bon\b/u);
  // Back, by the keyboard
  await stage.getByRole("button", { name: /Your agent runs/u }).focus();
  await page.keyboard.press("Enter");
  await expect(scene).toHaveAttribute("data-scene", "claude");
  await expect(stage.locator('[data-step="agent"]')).toHaveClass(/\bon\b/u);
});

test("the hero is plain until a mouse moves over it, then its grid shows around the pointer", async ({
  page,
}) => {
  await page.goto("/");
  const hero = page.locator(".hero");
  const lit = () =>
    hero.evaluate((el) => getComputedStyle(el, "::before").opacity);
  await expect(hero).not.toHaveClass(/\blit\b/u);
  expect(await lit()).toBe("0");
  const box = await hero.boundingBox();
  if (!box) {
    throw new Error("the hero has no box");
  }
  await page.mouse.move(box.x + 120, box.y + 90);
  await page.mouse.move(box.x + 140, box.y + 100);
  await expect(hero).toHaveClass(/\blit\b/u);
  await expect
    .poll(() => hero.evaluate((el) => el.style.getPropertyValue("--gx")))
    .toBe("140px");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 400);
  await expect(hero).not.toHaveClass(/\blit\b/u);
});

test("with less motion, the hero holds one frame, and the visitor's presses don't change it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const stage = page.locator("[data-stage]");
  // The app in front, the first node picked and its change reviewed
  await expect(stage.locator(".st-scene")).toHaveAttribute("data-scene", "app");
  await expect(stage).not.toHaveAttribute("data-live");
  await expect(stage.locator('[data-change="delay"]')).toHaveClass(/\bdone\b/u);
  // A press of the visitor's own on the hero's review reaches nothing
  const offline = stage.locator('[data-check="4"]');
  await offline.click();
  await expect(stage.locator('[data-change="online"]')).not.toHaveClass(
    /\bdone\b/u
  );
});

test("the hero's install names the three systems by their marks", async ({
  page,
}) => {
  await page.goto("/");
  const install = page.locator(".hero [data-os-switch]");
  await install.getByRole("button", { name: "Linux" }).click();
  await expect(install.getByText(/install\.sh/u)).toBeVisible();
  await install.getByRole("button", { name: "macOS" }).click();
  await expect(install.getByText(/install\.sh/u)).toBeVisible();
  await install.getByRole("button", { name: "Windows" }).click();
  await expect(install.getByText(/install\.ps1/u)).toBeVisible();
});

test("one change, A to Z, by flow and on the agent's tour, each the visitor's to use", async ({
  page,
}) => {
  await page.goto("/#grouped");
  const box = page.locator("[data-grouped]");
  // The page opens by flow: the app's review, the doc's own change the tree itself
  const flow = box.locator('[data-view="flow"]');
  await expect(flow).toBeVisible();
  await expect(box.locator('[data-part="doc"]')).toBeHidden();
  // Folding a node by its dot hides what hangs under it
  const tryAgain = flow.locator('.grp[data-node="3"]');
  await tryAgain.locator(".tm").click();
  await expect(tryAgain).toHaveAttribute("aria-expanded", "false");
  await expect(flow.locator('.grp[data-node="4"]')).toHaveClass(/\bgone\b/u);
  // Checking a node reviews its changes
  await flow.locator('[data-check="2"]').click();
  await expect(flow.locator('[data-change="delay"]')).toHaveClass(/\bdone\b/u);

  await box.getByRole("button", { name: "A to Z" }).click();
  const files = box.locator('[data-view="az"] .gp-part');
  await expect(files).toHaveCount(7);
  await expect(files.first()).toContainText("docs/retry.md");
  await expect(flow).toBeHidden();

  // The tour, a step at a time
  await box.getByRole("button", { name: "The agent's tour" }).click();
  const tour = box.locator('[data-view="tour"]');
  await expect(tour.locator("[data-step]:visible h4")).toHaveText(
    "The flow first"
  );
  await tour.getByRole("button", { name: /Mark reviewed, next/u }).click();
  await expect(tour.locator("[data-step]:visible h4")).toHaveText("The rule");
  await expect(tour.locator("[data-tour-done]")).toHaveText("1");
  await tour.getByRole("button", { name: "Back" }).click();
  await expect(tour.locator("[data-step]:visible h4")).toHaveText(
    "The flow first"
  );
  await tour.getByRole("button", { name: /One flag/u }).click();
  await expect(tour.locator("[data-step]:visible h4")).toHaveText("One flag");
});

test("checking every node of a review, the code no node explains too, leaves nothing unreviewed", async ({
  page,
}) => {
  await page.goto("/#review");
  const review = page.locator("#review [data-review]");
  for (const id of ["1", "4", "loose"]) {
    // oxlint-disable-next-line no-await-in-loop -- one check after another, as the visitor presses them.
    await review.locator(`[data-check="${id}"]`).click();
  }
  // A node whose changes another's check reviewed shows done already
  await expect(review.locator('[data-check="2"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(review.locator("[data-change]:not(.done)")).toHaveCount(0);
  await expect(review.locator("[data-done]")).toHaveText("3");
  await expect(review.getByRole("button", { name: "Approve" })).toBeEnabled();
});

test("the review marks your agent's calls beside your checks, and takes the tree motions only while it has focus", async ({
  page,
}) => {
  await page.goto("/#review");
  const review = page.locator("#review [data-review]");
  // Your agent's marks: a ✗ on the debug line, beside your round checks
  await expect(
    review.getByRole("img", { name: /Your agent's call: wrong/u })
  ).toHaveCount(1);
  // Never page-wide: before the demo has focus, S picks nothing in it
  await page.keyboard.press("s");
  await expect(review.locator(".grp.sel")).toHaveCount(0);
  // Clicked into: S moves the pick down the tree, Space marks what's picked
  await review.locator(".rv-code .cx").first().click();
  for (const key of ["s", "s", "s"]) {
    // oxlint-disable-next-line no-await-in-loop -- one key after another, as the visitor presses them.
    await page.keyboard.press(key);
  }
  await expect(review.locator(".grp.sel")).toHaveAttribute("data-node", "2");
  await page.keyboard.press(" ");
  await expect(review.locator('[data-change="delay"]')).toHaveClass(
    /\bdone\b/u
  );
  // Up to the root, then Enter twice marks the whole flow, Backspace twice unmarks it
  await page.keyboard.press("w");
  await page.keyboard.press("w");
  await expect(review.locator(".grp.sel")).toHaveAttribute("data-node", "0");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(review.locator("[data-done]")).toHaveText("2");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(review.locator("[data-done]")).toHaveText("0");
});

test("Diff lays the change out file by file with no tree docs: your checks, your agent's calls, the verdict", async ({
  page,
}) => {
  await page.goto("/#diff");
  const diff = page.locator("#diff .diff-demo");
  // A card a file, in the order of the files' list: the code alone, its tree doc left to Review
  expect(
    await diff
      .locator("article[data-file]")
      .evaluateAll((cards) => cards.map((card) => card.dataset.file))
  ).toEqual([
    "src/log.ts",
    "src/net.ts",
    "src/retry.test.ts",
    "src/retry.ts",
    "src/upload.ts",
  ]);
  // No tree docs: a line offers to set treefy up, and no card is flagged for want of a node
  await expect(diff.getByText(/^No tree docs here yet/u)).toBeVisible();
  await expect(diff.getByText("Initialize treefy now")).toBeVisible();
  await expect(diff.getByText("No node explains it")).toHaveCount(0);
  // Your checks beside your agent's calls, and the verdict with the files reviewed
  await expect(diff.locator("article.done")).toHaveCount(2);
  await expect(
    diff.getByRole("img", { name: /Your agent's call: wrong/u })
  ).toHaveCount(1);
  await expect(diff.getByText("changed since your review")).toBeVisible();
  await expect(diff.getByText("Request changes")).toBeVisible();
  await expect(diff.getByText("2/5 files reviewed")).toBeVisible();
  // The files' list beside the cards where there's room for both, as in the app
  const files = diff.locator(".df-files");
  await ((page.viewportSize()?.width ?? 0) >= 1440
    ? expect(files.locator("li")).toHaveCount(5)
    : expect(files).toBeHidden());
});

test("the page's rail checks a part as you pass it, and the visitor's press checks or clears it", async ({
  page,
}) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 768,
    "the rail shows from 768 px"
  );
  // Opened at a part: the parts above it start unchecked
  await page.goto("/#claude");
  const dot = (id: string) => page.locator(`#${id} .sec-head .node .tm`);
  await expect(dot("grouped")).toHaveAttribute("aria-pressed", "false");
  await expect(dot("claude")).toHaveAttribute("aria-pressed", "true");
  // Passed on the way down
  await page.locator("#parts").scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 400);
  await expect(dot("parts")).toHaveAttribute("aria-pressed", "true");
  // By hand: cleared, and checked again
  await dot("claude").click();
  await expect(dot("claude")).toHaveAttribute("aria-pressed", "false");
  await dot("claude").click();
  await expect(dot("claude")).toHaveAttribute("aria-pressed", "true");
});

test("pointing at a line of the tree lights the words it stands for", async ({
  page,
}) => {
  // From the top, not the section's address: a page still easing to an anchor moves the words from under the pointer
  await page.goto("/");
  const pair = page.locator('[data-pair="reply"]');
  await pair.locator('.grp[data-node="2"]').hover();
  await expect(pair.locator('[data-seg="3"]')).toHaveClass(/\blit\b/u);
  await expect(pair.locator('[data-seg="0"]')).not.toHaveClass(/\blit\b/u);
});

test("Claude's tree folds by its step, filters by its legend and highlights a row", async ({
  page,
}) => {
  await page.goto("/#claude");
  const tree = page.locator("#claude .rtree");
  const row = (words: string) => tree.locator(".rp-row", { hasText: words });
  const fold = tree.getByRole("button", {
    name: "Fold or open The network drops mid-send",
  });
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(row("Offline")).toHaveClass(/\bgone\b/u);
  await fold.click();
  await expect(row("Offline")).not.toHaveClass(/\bgone\b/u);
  // Folding highlights nothing
  await expect(tree.locator(".rp-row.at")).toHaveCount(0);

  // A marker's filter: its lines and the lines above them; the picked one pressed again is All
  const next = tree.getByRole("button", { name: /Next/u });
  const all = tree.getByRole("button", { exact: true, name: "All" });
  await next.click();
  await expect(row("Keep it queued instead")).not.toHaveClass(/\bgone\b/u);
  await expect(row("Five tries pass in one tunnel")).not.toHaveClass(
    /\bgone\b/u
  );
  await expect(row("Offline")).toHaveClass(/\bgone\b/u);
  await next.click();
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(row("Offline")).not.toHaveClass(/\bgone\b/u);

  // A marker's number names its legend under the pointer
  await row("Keep it queued instead").locator(".rp-pill").hover();
  await expect(tree.locator(".rp-tip")).toHaveText("next");

  // A press anywhere on a row highlights it, one row at a time; pressed again, it clears
  const five = row("Five tries pass in one tunnel");
  await five.locator(".rp-name").click();
  await expect(five).toHaveClass(/\bat\b/u);
  await row("Offline").locator(".rp-desc").click();
  await expect(five).not.toHaveClass(/\bat\b/u);
  await expect(row("Offline")).toHaveClass(/\bat\b/u);
  await row("Offline").locator(".rp-name").click();
  await expect(tree.locator(".rp-row.at")).toHaveCount(0);
});

test("the three ways to get treefy: one line, a release, the source", async ({
  page,
}) => {
  await page.goto("/#download");
  const ways = page.locator("#download .get-card");
  await expect(ways).toHaveCount(3);
  const release = ways.nth(1);
  await release.getByRole("button", { name: "macOS" }).click();
  await expect(
    release.getByRole("link", { name: /Apple silicon/u })
  ).toHaveAttribute("href", "/dl/cli/macos/arm64");
  await expect(
    ways.nth(2).getByText("pnpm --filter @treefy/cli build:bin host")
  ).toBeVisible();
});

test("each question opens its answer", async ({ page }) => {
  await page.goto("/#questions");
  const questions = page.locator("#questions");
  await questions.getByText("Do I need Claude?").click();
  await expect(
    questions.getByText(/The app and the CLI work on any repo/u)
  ).toBeVisible();
  await questions.getByText("Do I need tree docs to use it?").click();
  await expect(
    questions.getByText(/The Diff tab reviews any PR/u)
  ).toBeVisible();
});
