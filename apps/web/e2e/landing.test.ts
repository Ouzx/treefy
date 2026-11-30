import { expect, test } from "@playwright/test";

test("the hero plays treefy at work, and its button pauses and plays it", async ({
  page,
}) => {
  await page.goto("/");
  const stage = page.locator("[data-stage]");
  await expect(stage).toHaveAttribute("data-live", "");
  const pause = page.getByRole("button", { name: "Pause the demo" });
  await pause.click();
  await expect(stage).toHaveAttribute("data-paused", "");
  const play = page.getByRole("button", { name: "Play the demo" });
  await play.click();
  await expect(stage).not.toHaveAttribute("data-paused");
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
  await expect(
    page.getByRole("button", { name: "Pause the demo" })
  ).toBeHidden();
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

test("one change, laid out A to Z, by flow and on the agent's tour", async ({
  page,
}) => {
  await page.goto("/#grouped");
  const box = page.locator("[data-grouped]");
  const shown = box.locator(".gp-list > li:visible");
  await box.getByRole("button", { name: "A to Z" }).click();
  await expect(shown.first()).toContainText("docs/retry.md");
  await expect(shown).toHaveCount(7);
  await box.getByRole("button", { name: "By flow" }).click();
  await expect(shown.first()).toContainText("Retries");
  await expect(box.locator('[data-part="doc"]')).toBeHidden();
  await box.getByRole("button", { name: "The agent's tour" }).click();
  await expect(shown.first()).toContainText("The flow first");
  await expect(shown.nth(1)).toContainText("docs/retry.md");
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

test("Claude's tree folds by its step, filters by its legend and marks your place", async ({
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

  // A marker's filter: its lines and the lines above them
  await tree.getByRole("button", { name: /Next/u }).click();
  await expect(row("Keep it queued instead")).not.toHaveClass(/\bgone\b/u);
  await expect(row("Five tries pass in one tunnel")).not.toHaveClass(
    /\bgone\b/u
  );
  await expect(row("Offline")).toHaveClass(/\bgone\b/u);
  await tree.getByRole("button", { exact: true, name: "All" }).click();
  await expect(row("Offline")).not.toHaveClass(/\bgone\b/u);

  const mark = tree.getByRole("button", {
    name: "Mark Five tries pass in one tunnel as where you read",
  });
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await expect(row("Five tries pass in one tunnel")).toHaveClass(/\bat\b/u);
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
});
