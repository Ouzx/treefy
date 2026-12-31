import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";

import { open, rests } from "./open";
import { test } from "./test";

const repo = () => join(process.env.TREEFY_E2E_HOME!, "tea-timer");
const git = (...args: string[]) =>
  String(
    execFileSync("git", [
      "-C",
      repo(),
      "-c",
      "user.name=Sample",
      "-c",
      "user.email=sample@example.com",
      ...args,
    ])
  ).trim();

// One file with a card of two changes under each of three nodes: read, they're folded, and say only the first of theirs (ADR-180)
test("the find goes to a line of a card that's read and folded, though the file has others over it on the page", async ({
  page,
}) => {
  const names = ["rinse", "warm", "fill"];
  const code = (n: number) =>
    names
      .map(
        (x) =>
          `export function ${x}() {\n  start("${x}", ${n});\n${Array.from({ length: 12 }, (_, i) => `  step("${x}", ${i});`).join("\n")}\n  return "${x}er${n}";\n}\n`
      )
      .join(`${"// The kettle sings\n".repeat(9)}`);
  const head = git("rev-parse", "--abbrev-ref", "HEAD");
  const write = (n: number) => {
    mkdirSync(join(repo(), "src"), { recursive: true });
    writeFileSync(join(repo(), "src/pot.ts"), code(n));
    writeFileSync(
      join(repo(), "docs/pot.md"),
      `# The pot\n\n\`\`\`tree\nThe pot\n${names.map((x, i) => `${i === 2 ? "└" : "├"}── ${x} it ${n} → src/pot.ts#${x}`).join("\n")}\n\`\`\`\n`
    );
    git("add", "src/pot.ts", "docs/pot.md");
    git("commit", "-qm", `The pot, ${n}`);
  };
  git("checkout", "-q", "--detach");
  try {
    write(1);
    write(2);
    const entry = `commit:${git("rev-parse", "HEAD")}`;
    await open(page, `#review?entry=${encodeURIComponent(entry)}`);
    await expect(page.locator('.chg[data-its="4 5"]')).toBeVisible();
    await page.getByRole("button", { name: "Check all" }).click();
    await expect(page.locator(".chgpane .chg.open")).toHaveCount(0);
    await rests(page);
    await page.keyboard.press("Control+KeyF");
    await page.keyboard.type("filler2");
    await page.keyboard.press("Enter");
    await expect(page.locator(".chgpane .fd-on")).toContainText("filler2");
    await expect(page.locator('.chg[data-its="4 5"]')).toHaveClass(/open/);
    await expect(page.locator('.chg[data-its="0 1"]')).not.toHaveClass(/open/);
  } finally {
    git("checkout", "-q", "-f", head);
  }
});
