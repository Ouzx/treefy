import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, overflow } from "./open";
import { test } from "./test";

/** Chips (ADR-165), on a function a state goes through, a case a node. */
const CODE = (more = "") => `export function advance(order: Order, to: string) {
  if (order.state === "PACKED" && to === "ON_DELIVERY") {
    return save(order, "ON_DELIVERY");
  }
${more}  if (order.state === "DELIVERED") {
    throw new HttpError(${more ? 410 : 409});
  }
  return save(order, to);
}
`;
const DOC = (more = "") => `# Orders

\`\`\`tree
Orders: how an order gets to the door
└── http#"PATCH /orders/{id}/state" ... one state at a time, for role#ORDERS_WRITE → src/orders.ts#advance
    ├── state#PACKED to state#ON_DELIVERY → event#order.shipped
${more}    ├── From state#DELIVERED → http#${more ? 410 : 409}
    └── Left there for a week → job#nightly-chase asks the van
\`\`\`

## http#"PATCH /orders/{id}/state"

\`src/orders.ts#advance\` moves it. In state#ON_DELIVERY it waits for the van, tag#"no way back" but by hand.
`;

/** The repo, made once a worker, served beside the sample. */
async function serveDepot(page: Page) {
  const at = join(process.env.TREEFY_E2E_TEAPOT!, "../depot");
  if (!existsSync(at)) {
    const git = (...args: string[]) =>
      execFileSync("git", [
        "-C",
        at,
        "-c",
        "user.name=Sam Lee",
        "-c",
        "user.email=sam@example.com",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ]);
    const put = (code: string, doc: string, subject: string) => {
      writeFileSync(join(at, "src/orders.ts"), code);
      writeFileSync(join(at, "docs/index.md"), doc);
      git("add", "-A");
      git("commit", "-qm", subject);
    };
    mkdirSync(join(at, "src"), { recursive: true });
    mkdirSync(join(at, "docs"));
    git("init", "-q", "-b", "main");
    put(CODE(), DOC(), "feat: orders on their way");
    git("checkout", "-q", "-b", "wt/returns");
    put(
      CODE(
        '  if (order.state === "ON_DELIVERY" && order.tries > 2) {\n    return save(order, "RETURNED");\n  }\n'
      ),
      DOC("    ├── state#ON_DELIVERY, three tries → state#RETURNED\n"),
      "feat: an order comes back"
    );
    // The doc with chips where it had words, then one more word beside them
    git("checkout", "-q", "-b", "wt/chips");
    const now = readFileSync(join(at, "docs/index.md"), "utf-8");
    const doc = now
      .replace("From state#DELIVERED", "From role#DELIVERED")
      .replace("job#nightly-chase", "nightly-chase");
    put(readFileSync(join(at, "src/orders.ts"), "utf-8"), doc, "docs: chips");
  }
  const link = new URL(process.env.TREEFY_E2E_URL!);
  await page.request.post(`${link.origin}/api/projects`, {
    data: { path: at },
    headers: { authorization: `Bearer ${link.searchParams.get("key")}` },
  });
}

// Off the worker's server again: the tests after these count its projects
test.afterEach(async ({ page }) => {
  const link = new URL(process.env.TREEFY_E2E_URL!);
  await page.request.delete(`${link.origin}/api/projects?name=depot`, {
    headers: { authorization: `Bearer ${link.searchParams.get("key")}` },
  });
});

const REVIEW = "#review?entry=branch%3Awt%2Freturns";
/** The words lit now by the chip under the pointer, in order. */
const lit = (page: Page) =>
  page.evaluate(() =>
    [...((CSS.highlights.get("chip") ?? []) as Iterable<Range>)].map((r) =>
      r.toString()
    )
  );

test("the chip under the pointer lights its like in the tree, the words and the code, no other, and nothing once it's off; a chip copies and is found as written", async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await serveDepot(page);
  await open(page, REVIEW, "dark", "depot", undefined, false, {
    lines: "around",
  });
  expect(await lit(page)).toEqual([]);
  const state = page.locator('.chgpane .s-chip[data-v="ON_DELIVERY"]');
  await state.first().hover();
  const all = await lit(page);
  expect(new Set(all)).toEqual(new Set(["ON_DELIVERY"]));
  // Each chip of it, in the tree beside the page too, and each time the code says it
  const chips = await page.locator('.s-chip[data-v="ON_DELIVERY"]').count();
  const inCode = await page
    .locator(".chgpane .cl .src", { hasText: "ON_DELIVERY" })
    .count();
  expect(chips).toBeGreaterThan(3);
  expect(inCode).toBeGreaterThan(0);
  expect(all.length).toBeGreaterThanOrEqual(chips + inCode);
  await page.mouse.move(5, 5);
  expect(await lit(page)).toEqual([]);
  // Plain inline, each and its signs: an inline block may go undrawn in a name's box that ends in an ellipsis
  const boxes = await page.evaluate(() =>
    [...document.querySelectorAll(".s-chip, .s-chip *")].flatMap((x) => [
      getComputedStyle(x).display,
      getComputedStyle(x, "::before").display,
    ])
  );
  expect(new Set(boxes)).toEqual(new Set(["inline"]));
  // In the tree at the left its value alone, on a row as high as any other
  const rows = page.locator(".onetree .onerow:not(.top)");
  const high = await rows.evaluateAll((x) =>
    x.map((r) => r.getBoundingClientRect().height)
  );
  expect(new Set(high).size).toBe(1);
  await expect(page.locator(".onetree .s-chip").first()).toHaveCSS(
    "border-top-width",
    "0px"
  );
  // Copied, it's what its doc says
  const words = page.locator(".chgpane .says", {
    hasText: "waits for the van",
  });
  await words.evaluate((el) => getSelection()!.selectAllChildren(el));
  await page.keyboard.press("Control+c");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(
    'In state#ON_DELIVERY it waits for the van, tag#"no way back" but by hand.'
  );
  // The page's find has it by its value, and as it's written
  await page.keyboard.press("Control+f");
  for (const typed of ["ON_DELIVERY", "state#ON_DELIVERY"]) {
    await page.keyboard.press("Control+a");
    await page.keyboard.type(typed);
    await expect(page.locator(".fd-q")).toHaveValue(typed);
    await expect(page.locator(".fd-n")).toHaveText(/[1-9]/);
  }
});

test("a reference to code is a chip by its symbol's name, its path in its tooltip: pressed, or by Enter, its code opens over the page; under the pointer its name lights in the code", async ({
  page,
}) => {
  await serveDepot(page);
  await open(page, REVIEW, "dark", "depot", undefined, false, {
    lines: "around",
  });
  const chip = page.locator('.chgpane .s-chip[data-is="code"]').first();
  await expect(chip).toHaveAttribute("title", "src/orders.ts#advance");
  await expect(chip).toHaveText("src/orders.ts#advance");
  await expect(page.locator(".chgpane")).not.toContainText("Its code");
  await chip.hover();
  const all = await lit(page);
  expect(new Set(all)).toEqual(new Set(["advance"]));
  expect(all.length).toBeGreaterThan(
    await page.locator('.s-chip[data-v="src/orders.ts#advance"]').count()
  );
  const at = page.url();
  for (const how of ["a press", "Enter"]) {
    if (how === "Enter") {
      await chip.focus();
      await page.keyboard.press("Enter");
    } else {
      await chip.click();
    }
    await expect(page.locator(".pk-h"), how).toContainText("orders.ts");
    await expect(page.locator(".pk-l").first(), how).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".pk"), how).toHaveCount(0);
  }
  expect(page.url()).toBe(at);
});

test("nodes whose chips alone changed are one line with one check, and each leads to its place: in Review its row, in the Wizard its words over the page", async ({
  page,
}) => {
  await serveDepot(page);
  // The last commit alone, whose chips are all it changed
  const last = execFileSync("git", [
    "-C",
    join(process.env.TREEFY_E2E_TEAPOT!, "../depot"),
    "rev-parse",
    "wt/chips",
  ]);
  const entry = `entry=${encodeURIComponent(`commit:${String(last).trim()}`)}`;
  await open(page, `#review?${entry}`, "dark", "depot", undefined, false);
  const line = page.locator(".onerow", { hasText: "Only chips changed" });
  await expect(line).toHaveCount(1);
  // But a heading's, which stands for what's under it
  await expect(page.locator(".onerow:not(.bare) .ck")).toHaveCount(1);
  await page.locator(".says summary", { hasText: "2 nodes" }).click();
  await page
    .locator(".says .hereref", { hasText: "Left there for a week" })
    .click();
  await expect(page.locator(".onerow.sel")).toHaveText("Left there for a week");
  await expect(page.locator(".blk", { hasText: "asks the van" })).toBeVisible();
  await line.locator(".ck").click();
  await expect(line.locator(".ck")).toHaveClass(/done/);
  await open(page, `#wizard?${entry}`, "dark", "depot", undefined, false);
  await expect(page.locator(".wfold")).toHaveCount(1);
  await expect(page.locator(".wfold .ck")).toHaveClass(/done/);
  await page.locator(".wfold-b", { hasText: "Only chips changed" }).click();
  await page.locator(".wfold .hereref", { hasText: "DELIVERED" }).click();
  await expect(page.locator(".pk")).toContainText("DELIVERED");
  await page.keyboard.press("Escape");
  await expect(page.locator(".pk")).toHaveCount(0);
  await expect(page.locator(".wfold.open")).toHaveCount(1);
});

for (const theme of ["dark", "light"] as const) {
  test(`${theme}: a state through a function's cases, each kind in one quiet look, a value that changed as both`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await serveDepot(page);
    await open(page, REVIEW, theme, "depot", undefined, true, {
      lines: "around",
    });
    const both = page.locator('.chgpane .s-chip[data-is="http"]:not(.s-http)');
    await expect(both).toHaveText(["http#409", "http#410"]);
    await expect(both.locator("del, ins")).toHaveCount(4);
    expect(await overflow(page)).toEqual([]);
    await expect(page).toHaveScreenshot(`chips-review-${theme}.png`);
  });
}
