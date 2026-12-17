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

test("one change, A to Z, by flow and on the agent's tour, each the visitor's to use, a check counting in all three", async ({
  page,
}) => {
  await page.goto("/#grouped");
  const box = page.locator("[data-grouped]");
  // The page opens by flow: the app's review, the doc's own change the tree itself
  const flow = box.locator('[data-view="flow"]');
  await expect(flow).toBeVisible();
  await expect(box.locator('.gp-part[data-part="doc"]')).toBeHidden();
  // Folding a node by its dot hides what hangs under it
  const parse = flow.locator('.grp[data-node="2"]');
  await parse.locator(".tm").click();
  await expect(parse).toHaveAttribute("aria-expanded", "false");
  await expect(flow.locator('.grp[data-node="4"]')).toHaveClass(/\bgone\b/u);
  await parse.locator(".tm").click();
  // Checking a node reviews its changes
  await flow.locator('[data-check="4"]').click();
  await expect(flow.locator('[data-change="park"]')).toHaveClass(/\bdone\b/u);

  await box.getByRole("button", { name: "A to Z" }).click();
  const files = box.locator('[data-view="az"] .gp-part');
  await expect(files).toHaveCount(7);
  await expect(files.first()).toContainText("docs/ingest.md");
  await expect(flow).toBeHidden();
  // The flow's check is A to Z's too; a file opens to its code, and its check is the flow's
  await expect(box.locator('[data-az-check="park"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  const parsed = box.locator('.gp-part[data-part="parse"]');
  await parsed.locator("summary").click();
  await expect(
    parsed.locator(".cl", { hasText: "park(row, str(err), run_id)" })
  ).toBeVisible();
  await box.locator('[data-az-check="limit"]').click();
  await expect(flow.locator('[data-change="limit"]')).toHaveClass(/\bdone\b/u);

  // The tour, a step at a time, its steps checked as the other two checked them
  await box.getByRole("button", { name: "The agent's tour" }).click();
  const tour = box.locator('[data-view="tour"]');
  await expect(tour.locator("[data-step]:visible h4")).toHaveText(
    "The flow first"
  );
  await expect(tour.locator("[data-tour-done]")).toHaveText("2");
  await tour.getByRole("button", { name: /Mark reviewed, next/u }).click();
  await expect(tour.locator("[data-step]:visible h4")).toHaveText(
    "Where a bad reading goes"
  );
  await expect(tour.locator("[data-tour-done]")).toHaveText("3");
  await tour.getByRole("button", { name: "Back" }).click();
  await expect(tour.locator("[data-step]:visible h4")).toHaveText(
    "The flow first"
  );
  await tour.getByRole("button", { name: /One flag/u }).click();
  await expect(tour.locator("[data-step]:visible h4")).toHaveText("One flag");
});

test("a flow beside its code: a node lights its lines, a line its nodes, a stale name says so, and it folds", async ({
  page,
}) => {
  await page.goto("/#flows");
  const demo = page.locator("[data-flow-demo]");
  const lit = demo.locator(".cl.hl");
  // An option lights its own line
  await demo.locator('.grp[data-node="3"] .nm').click();
  await expect(lit).toHaveCount(1);
  await expect(lit).toContainText("flag.map(Path::to_path_buf)");
  // A line lights the nodes that explain it, the deepest picked: the must-read token
  await demo.locator(".cl", { hasText: "MOORLINE_TOKEN" }).click();
  const token = demo.locator('.grp[data-node="10"]');
  await expect(token).toHaveClass(/\bsel\b/u);
  await expect(token.locator(".chip.must")).toBeVisible();
  await expect(demo.locator('.grp[data-node="0"]')).toHaveClass(/\blinked\b/u);
  // A stale name lights nothing, and the line under the tree says why
  await demo.locator('.grp[data-node="8"] .nm').click();
  await expect(lit).toHaveCount(0);
  await expect(demo.locator("[data-hint]")).toContainText("Stale");
  // By the keys: the code's last line, picked with Enter
  await demo.locator(".fd-code").focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(token).toHaveClass(/\bsel\b/u);
  // A step with options under it folds by its dot
  const find = demo.locator('.grp[data-node="2"]');
  await find.locator(".tm").click();
  await expect(find).toHaveAttribute("aria-expanded", "false");
  await expect(demo.locator('.grp[data-node="3"]')).toHaveClass(/\bgone\b/u);
});

test("checking every node of a review, the code no node explains too, leaves nothing unreviewed", async ({
  page,
}) => {
  await page.goto("/#review");
  const review = page.locator("#review [data-review]");
  for (const id of ["3", "4", "loose"]) {
    // oxlint-disable-next-line no-await-in-loop -- one check after another, as the visitor presses them.
    await review.locator(`[data-check="${id}"]`).click();
  }
  // A node whose changes another's check reviewed shows done already
  await expect(review.locator('[data-check="5"]')).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(review.locator("[data-change]:not(.done)")).toHaveCount(0);
  await expect(review.locator("[data-done]")).toHaveText("4");
  await expect(review.getByRole("button", { name: "Approve" })).toBeEnabled();
});

test("a change pressed in the review lights the nodes that explain it", async ({
  page,
}) => {
  await page.goto("/#review");
  const review = page.locator("#review [data-review]");
  await review.locator('[data-change="events"] .cl').first().click();
  await expect(review.locator(".grp.linked")).toHaveCount(2);
  await expect(review.locator('.grp[data-node="4"]')).toHaveClass(
    /\blinked\b/u
  );
  await expect(review.locator('.grp[data-node="5"]')).toHaveClass(
    /\blinked\b/u
  );
  await expect(review.locator('[data-change="events"]')).toHaveClass(
    /\bsel\b/u
  );
  // Code no node explains lights its own row, listed with All
  await review.getByRole("button", { exact: true, name: "All" }).click();
  await review.locator('[data-change="debug"] .cl').first().click();
  await expect(review.locator(".grp.linked")).toHaveAttribute(
    "data-node",
    "loose"
  );
});

test("the review marks your agent's calls beside your checks, and takes the tree motions only while it has focus", async ({
  page,
}) => {
  await page.goto("/#review");
  const review = page.locator("#review [data-review]");
  // Never page-wide: before the demo has focus, S picks nothing in it
  await page.keyboard.press("s");
  await expect(review.locator(".grp.sel")).toHaveCount(0);
  // Your agent's marks, all three calls, beside your round checks, every change listed
  await review.getByRole("button", { exact: true, name: "All" }).click();
  await expect(
    review.getByRole("img", { name: /Your agent's call: wrong/u })
  ).toHaveCount(3);
  await expect(
    review.getByRole("img", { name: /Your agent's call: worth a look/u })
  ).toHaveCount(2);
  await expect(
    review.getByRole("img", { name: /Your agent's call: fine to skim/u })
  ).toHaveCount(2);
  // Clicked into: S moves the pick down the tree, Space marks what's picked
  await review.locator(".rv-code .cx").first().click();
  for (const key of ["s", "s", "s", "s"]) {
    // oxlint-disable-next-line no-await-in-loop -- one key after another, as the visitor presses them.
    await page.keyboard.press(key);
  }
  await expect(review.locator(".grp.sel")).toHaveAttribute("data-node", "3");
  await page.keyboard.press(" ");
  await expect(review.locator('[data-change="apply"]')).toHaveClass(
    /\bdone\b/u
  );
  // Up to the root, then Enter twice marks the whole flow, Backspace twice unmarks it
  for (const key of ["w", "w", "w"]) {
    // oxlint-disable-next-line no-await-in-loop -- one key after another, as the visitor presses them.
    await page.keyboard.press(key);
  }
  await expect(review.locator(".grp.sel")).toHaveAttribute("data-node", "0");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(review.locator("[data-done]")).toHaveText("2");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(review.locator("[data-done]")).toHaveText("0");
});

test("picking a node lists only its changes, as the app's Picked does, and All lists them all", async ({
  page,
}) => {
  await page.goto("/#review");
  const review = page.locator("#review [data-review]");
  const listed = () =>
    review
      .locator("[data-change]:visible")
      .evaluateAll((cards) => cards.map((card) => card.dataset.change));
  const title = review.locator("[data-scope-title]");
  const node = (id: string) => review.locator(`.grp[data-node="${id}"] .nm`);
  // None picked: every change the flow explains, as with its root
  expect(await listed()).toEqual(["apply", "events"]);
  await expect(title).toHaveText("Payment webhooks");
  await node("4").click();
  expect(await listed()).toEqual(["events"]);
  await expect(title).toHaveText("its id seen before");
  // A node whose code didn't change lists nothing, and says so
  await node("1").click();
  expect(await listed()).toEqual([]);
  await expect(
    review.getByText("Nothing this node explains changed.")
  ).toBeVisible();
  // The code no node explains, its own; Picked and All don't apply to it, as in the app
  await review.locator('.grp[data-node="loose"]').click();
  expect(await listed()).toEqual(["test", "debug"]);
  await expect(
    review.getByRole("button", { exact: true, name: "All" })
  ).toBeHidden();
  await node("0").click();
  expect(await listed()).toEqual(["apply", "events"]);
  // All: every change whatever is picked, the node's own lit; Picked again, its own alone
  await review.getByRole("button", { exact: true, name: "All" }).click();
  await node("4").click();
  expect(await listed()).toEqual(["apply", "events", "test", "debug"]);
  await expect(title).toHaveText("All changes");
  await expect(review.locator('[data-change="events"]')).toHaveClass(
    /\bsel\b/u
  );
  await review.getByRole("button", { exact: true, name: "Picked" }).click();
  expect(await listed()).toEqual(["events"]);
  // The keys move the pick, and the list with it
  await review.locator('[data-change="events"] .cx').click();
  await page.keyboard.press("s");
  await expect(review.locator(".grp.sel")).toHaveAttribute("data-node", "5");
  expect(await listed()).toEqual(["events"]);
  await page.keyboard.press("s");
  expect(await listed()).toEqual([]);
});

test("a long line of code wraps inside its card, hanging under its own indent, with no sideways scroll", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  // The A to Z and tour views lay their code out too, each shown in turn
  const box = page.locator("[data-grouped]");
  for (const mode of ["A to Z", "The agent's tour", "By flow"]) {
    // oxlint-disable-next-line no-await-in-loop -- one view after another, as the visitor opens them.
    await box.getByRole("button", { name: mode }).click();
    if (mode === "A to Z") {
      // oxlint-disable-next-line no-await-in-loop -- the file with the longest lines opened, before the next view.
      await box.locator('.gp-part[data-part="limit"] summary').click();
    }
    // oxlint-disable-next-line no-await-in-loop -- each view measured while it shows.
    const over = await page.locator(".lines:visible").evaluateAll((all) =>
      all.flatMap((lines) => {
        const card = lines.closest(".chg, .gp-d, .fd-code, .pane");
        const edge = card?.getBoundingClientRect().right ?? 0;
        return lines.scrollWidth > lines.clientWidth + 1 ||
          lines.getBoundingClientRect().right > edge + 1
          ? [lines.closest("[id]")?.id ?? "?"]
          : [];
      })
    );
    expect(over, mode).toEqual([]);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  // The review's longest line wraps: its number and mark on its first row, its colour its whole height, its rest hanging
  const line = page
    .locator('#review [data-change="events"] .cl')
    .filter({ hasText: "ExecContext" });
  const rows = await line.evaluate((cl) => {
    // One row of code: the card's first line, too short to wrap
    const one = cl.parentElement?.querySelector(".cl")?.getBoundingClientRect();
    const code = cl.querySelector(".code");
    const range = document.createRange();
    range.selectNodeContents(code ?? cl);
    const rects = [...range.getClientRects()];
    const [first] = rects;
    const later = rects.filter((rect) => rect.top > (first?.top ?? 0) + 2);
    const number = cl.querySelectorAll(".ln")[1]?.getBoundingClientRect();
    return {
      first: first?.left ?? 0,
      gutter: number?.height ?? 0,
      hang: Math.min(...later.map((rect) => rect.left)),
      height: cl.getBoundingClientRect().height,
      line: one?.height ?? 0,
      numberTop: number?.top ?? 0,
      top: cl.getBoundingClientRect().top,
    };
  });
  expect(rows.height).toBeGreaterThan(rows.line * 1.5);
  expect(rows.gutter).toBeCloseTo(rows.height, 0);
  expect(rows.numberTop).toBeCloseTo(rows.top, 0);
  expect(rows.hang).toBeGreaterThan(rows.first);
});

test("the keys and the legend sit inside the review's frame, each wrapping whole, left-aligned", async ({
  page,
}) => {
  await page.goto("/#review");
  const review = page.locator("#review [data-review]");
  // Focused, as the visitor sees it walking the tree: the ring around the demo is the bar's frame too
  await review.locator(".rv-code .cx").first().click();
  await page.keyboard.press("s");
  const bar = review.locator(".rv-keys");
  await expect(bar).toBeVisible();
  const at = await bar.evaluate((strip) => {
    const demo = strip.closest("[data-review]")?.getBoundingClientRect();
    const keys = strip.querySelector(".rk-keys")?.getBoundingClientRect();
    const legend = strip.querySelector(".rk-legend")?.getBoundingClientRect();
    const calls = [...strip.querySelectorAll(".rk-three > span")].map((call) =>
      Math.round(call.getBoundingClientRect().top)
    );
    const own = strip.getBoundingClientRect();
    const items = [...strip.querySelectorAll(".rk-keys, .rk-legend")].flatMap(
      (group) =>
        [
          ...group.querySelectorAll("li, .rk-legend > span, .rk-three > span"),
        ].map((item) => item.getBoundingClientRect())
    );
    return {
      bottom: own.bottom - (demo?.bottom ?? 0),
      calls: new Set(calls).size,
      inside: items.every(
        (item) => item.left >= own.left && item.right <= own.right + 0.5
      ),
      left: own.left - (demo?.left ?? 0),
      legendBelow: (legend?.top ?? 0) >= (keys?.bottom ?? 0),
      legendLeft: (legend?.left ?? 0) - (keys?.left ?? 0),
      right: (demo?.right ?? 0) - own.right,
      scroll: strip.scrollWidth - strip.clientWidth,
    };
  });
  // Inside the frame's border, edge to edge, at its foot
  for (const gap of [at.left, at.right, -at.bottom]) {
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(1.5);
  }
  expect(at.scroll).toBeLessThanOrEqual(0);
  expect(at.inside).toBe(true);
  // The legend, wrapped whole under the keys, starts where they start; its three calls on one line
  expect(at.legendBelow ? at.legendLeft : 0).toBeCloseTo(0, 0);
  expect(at.calls).toBe(1);
});

/** A computed color as red, green and blue from 0 to 255: `rgb(…)`, `color(srgb …)` or `#rrggbb`. */
const rgb = (color: string) => {
  const c = color.trim();
  if (c.startsWith("#")) {
    return [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16));
  }
  const parts = (c.match(/[\d.]+/gu) ?? []).map(Number).slice(0, 3);
  return c.startsWith("color(") ? parts.map((v) => v * 255) : parts;
};
const luminance = (color: number[]) => {
  const [r = 0, g = 0, b = 0] = color.map((v) => {
    const x = v / 255;
    return x <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [x = 0, y = 0] = [luminance(a), luminance(b)].toSorted((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const near = (a: number[], b: number[]) =>
  a.every((v, i) => Math.abs(v - (b[i] ?? 0)) < 2);

for (const scheme of ["light", "dark"] as const) {
  test(`your agent's marks wear their call's color in ${scheme}, the spark always its own, each glyph 3:1 or more on its ground`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/#review");
    const tokens = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return {
        agent: root.getPropertyValue("--agent"),
        amber: root.getPropertyValue("--amber"),
        red: root.getPropertyValue("--red"),
      };
    });
    const marks = await page.locator("#review .call").evaluateAll((els) =>
      els.map((el) => ({
        color: getComputedStyle(el).color,
        ground: getComputedStyle(el).backgroundColor,
        kind: [...el.classList].find((c) => c !== "call") ?? "",
        spark: getComputedStyle(el, "::after").backgroundColor,
      }))
    );
    const SHADE: Record<string, string> = {
      ok: tokens.agent,
      q: tokens.amber,
      x: tokens.red,
    };
    expect(new Set(marks.map((mark) => mark.kind))).toEqual(
      new Set(["ok", "q", "x"])
    );
    for (const { color, ground, kind, spark } of marks) {
      const shade = rgb(SHADE[kind] ?? "");
      // ✗ is solid in its shade, its glyph cut out of it; ✓ and ? draw their glyph in it
      expect(near(rgb(kind === "x" ? ground : color), shade), kind).toBe(true);
      expect(near(rgb(spark), rgb(tokens.agent)), kind).toBe(true);
      expect(contrast(rgb(color), rgb(ground)), kind).toBeGreaterThanOrEqual(3);
    }
  });
}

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
    "cmd/server/main.go",
    "store/events.go",
    "webhook/apply_test.go",
    "webhook/handler.go",
  ]);
  // No tree docs: a line offers to set treefy up, and no card is flagged for want of a node
  await expect(diff.getByText(/^No tree docs here yet/u)).toBeVisible();
  await expect(diff.getByText("Initialize treefy now")).toBeVisible();
  await expect(diff.getByText("No node explains it")).toHaveCount(0);
  // Your checks beside your agent's calls, all three, and the verdict with the files reviewed
  await expect(diff.locator("article.done")).toHaveCount(2);
  await expect(
    diff.getByRole("img", { name: /Your agent's call: wrong/u })
  ).toHaveCount(2);
  await expect(diff.locator(".call.q")).toHaveCount(1);
  await expect(diff.locator(".call.ok")).toHaveCount(1);
  await expect(diff.getByText("changed since your review")).toBeVisible();
  await expect(diff.getByText("Request changes")).toBeVisible();
  await expect(diff.getByText("2/4 files reviewed")).toBeVisible();
  // The files' list beside the cards where there's room for both, as in the app
  const files = diff.locator(".df-files");
  await ((page.viewportSize()?.width ?? 0) >= 1440
    ? expect(files.locator("li")).toHaveCount(4)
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
  // Once the fonts are in: a font swapped in later reflows the code above, moving the line from under the pointer
  await page.evaluate(() => document.fonts.ready);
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
