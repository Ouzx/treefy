import { join } from "node:path";

import { expect } from "@playwright/test";

import { savePrereview } from "../shared/notes";
import { open } from "./open";
import { test } from "./test";

// A pre-review with no ✗ isn't of all the change: the files it says nothing of are said, on each page (ADR-177)
test("the files a pre-review says nothing of are a quiet line on Review, the Wizard and Diff, each a press from its card", async ({
  page,
}) => {
  const entry = `commit:${process.env.TREEFY_E2E_SHELVES}`;
  const at = `entry=${encodeURIComponent(entry)}`;
  const line = page.locator(".cstale", { hasText: "not pre-reviewed" });
  await open(page, `#diff?${at}`);
  await expect(line).toHaveCount(0);
  savePrereview(
    join(process.env.TREEFY_E2E_HOME!, "tea-timer", ".git/treefy"),
    {
      entry,
      steps: [
        {
          at: { doc: "docs/brew.md" },
          call: "✓",
          text: "Fine.",
          title: "The brew",
        },
      ],
      title: "All fine",
      written: "2026-12-01T10:00:00Z",
    }
  );
  for (const view of ["review", "wizard", "diff"]) {
    await open(page, `#${view}?${at}`);
    await expect(line).toContainText("1 file not pre-reviewed");
  }
  await line.getByRole("button").click();
  await page.locator(".sheet .unread-f", { hasText: "src/shelves.ts" }).click();
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(page).toHaveURL(/#diff\?.*file=src%2Fshelves\.ts/);
});
