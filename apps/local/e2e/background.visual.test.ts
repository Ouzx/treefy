import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { open, overflow } from "./open";
import { test } from "./test";

/** The picture behind the app (ADR-161): on from the start, made once, never under code, yours kept on this computer. */
const REVIEW = "#review?entry=branch%3Awt%2Fsteep-alarm";
const ON = { lines: "around", picture: "ours" };
const backdrop = (page: Page) => page.locator(".backdrop");
/** treefy's own, by their names in Settings and as they're kept (store.ts#PICTURES). */
const OURS = [
  ["The wood", "ours"],
  ["The lake", "lake"],
  ["The dunes", "dunes"],
  ["The north", "north"],
  ["The city", "city"],
  ["The deep", "deep"],
  ["Dots", "dots"],
  ["Grid", "grid"],
  ["Blobs", "blobs"],
  ["Paper", "paper"],
  ["Orbits", "orbits"],
  ["Silk", "silk"],
] as const;

/** The least and the most light of the picture as it stands, as WCAG counts it, and of the ground it's held to. */
const lights = (page: Page) =>
  page.evaluate(async () => {
    // What moves over it laid on it as the page does, each layer whole; an SVG's sheets as an image has them
    const [base, ...over] = await Promise.all(
      [...document.querySelector(".backdrop")!.children].map(async (x) => {
        if (x instanceof HTMLCanvasElement) {
          return x;
        }
        const image = new Image(1600, 900);
        image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(x))}`;
        await image.decode();
        return image;
      })
    );
    const el = document.createElement("canvas");
    [el.width, el.height] = [base!.width, base!.height];
    const c = el.getContext("2d")!;
    for (const x of [base!, ...over]) {
      c.drawImage(x, 0, 0, el.width, el.height);
    }
    const px = c.getImageData(0, 0, el.width, el.height).data;
    const one = (v: number) =>
      v <= 10.31475 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4;
    const light = (r: number, g: number, b: number) =>
      0.2126 * one(r) + 0.7152 * one(g) + 0.0722 * one(b);
    let [low, high] = [1, 0];
    for (let i = 0; i < px.length; i += 4) {
      const l = light(px[i]!, px[i + 1]!, px[i + 2]!);
      low = Math.min(low, l);
      high = Math.max(high, l);
    }
    const hover = getComputedStyle(document.documentElement)
      .getPropertyValue("--hover")
      .trim();
    const n = Number.parseInt(hover.slice(1), 16);
    return {
      low,
      high,
      ground: light(n >> 16, (n >> 8) & 255, n & 255),
    };
  });
/** A picture as a file: stripes of these colors, 900 by 600. */
const picture = (page: Page, colors: string[]) =>
  page.evaluate(async (colors) => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [900, 600];
    const at = c.getContext("2d")!;
    colors.forEach((color, i) => {
      at.fillStyle = color;
      at.fillRect((i * 900) / colors.length, 0, 900, 600);
    });
    return c.toDataURL("image/png").split(",")[1]!;
  }, colors);
const settings = async (page: Page, section = "Look") => {
  await expect(page.locator(".ix, .chg").first()).toBeVisible();
  await page.keyboard.press("p");
  await page.getByRole("tab", { name: section }).click();
};
const pick = (page: Page, what: string) =>
  page
    .locator(".srow", { hasText: "Picture" })
    .getByRole("button", { name: what })
    .click();

test("on from the start; code on ground of its own; one still layer with no blur left to make, and none under less transparency", async ({
  page,
}) => {
  await open(page, REVIEW, "dark", undefined, undefined, false, {
    picture: undefined,
  });
  await expect(backdrop(page)).toHaveCount(1);
  await expect(page.locator(".flowpane")).toBeVisible();
  await expect(page.locator(".chg").first()).toBeVisible();
  const drawn = await page.evaluate(() => {
    const alpha = (s: string) => {
      const c = getComputedStyle(document.querySelector(s)!).backgroundColor;
      const a = /[/,]\s*([\d.]+)\)$/.exec(c);
      return c.startsWith("rgb(") || !a ? 1 : Number(a[1]);
    };
    const b = getComputedStyle(document.querySelector(".backdrop")!);
    return {
      card: alpha(".chg"),
      side: alpha(".flowpane"),
      filter: `${b.filter} ${b.backdropFilter}`,
    };
  });
  expect(drawn.card).toBe(1);
  expect(drawn.side).toBeLessThan(1);
  expect(drawn.filter).toBe("none none");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
  });
  await expect(backdrop(page)).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.dataset.picture)
  ).toBeUndefined();
});

test("made once: no scroll, resize, page or setting of anything else makes it again; a theme does, once", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const own = CanvasRenderingContext2D.prototype.getImageData;
    Object.assign(window, { made: 0 });
    CanvasRenderingContext2D.prototype.getImageData = function getImageData(
      ...args
    ) {
      // A thumbnail in Settings is 280 across, and none of this
      if (args[2] > 280) {
        (window as unknown as { made: number }).made++;
      }
      return own.apply(this, args);
    };
  });
  const made = () =>
    page.evaluate(() => (window as unknown as { made: number }).made);
  await open(page, REVIEW, "dark", undefined, undefined, false, ON);
  await expect(backdrop(page)).toHaveCount(1);
  await page.waitForTimeout(900);
  const once = await made();
  expect(once).toBeGreaterThan(0);
  await page.mouse.move(900, 600);
  await page.mouse.wheel(0, 500);
  await page.setViewportSize({ width: 1100, height: 700 });
  for (const key of ["1", "4", "7", "2"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(150);
  }
  expect(await made()).toBe(once);
  await settings(page, "Look");
  await page.locator(".srow", { hasText: "Theme" }).getByText("Light").click();
  await page.waitForTimeout(1200);
  expect(await made()).toBe(once * 2);
  await expect(backdrop(page)).toHaveCount(1);
});

for (const [what, colors] of [
  ["white", ["#fff"]],
  ["black", ["#000"]],
  ["loud", ["#f00", "#0f0", "#00f", "#ff0", "#0ff", "#f0f", "#fff", "#000"]],
] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`${theme}: a ${what} picture of yours stays on the side of the light the words need`, async ({
      page,
    }) => {
      await open(page, REVIEW, theme, undefined, undefined, false, ON);
      await settings(page);
      await page.locator('input[type="file"]').setInputFiles({
        name: "mine.png",
        mimeType: "image/png",
        buffer: Buffer.from(await picture(page, [...colors]), "base64"),
      });
      await expect(
        page.getByRole("button", { name: "Another…" })
      ).toBeVisible();
      await page.waitForTimeout(900);
      await expect(backdrop(page)).toHaveCount(1);
      const { low, high, ground } = await lights(page);
      // Half a level of noise past it at most
      if (theme === "dark") {
        expect(high).toBeLessThan(ground * 1.06);
      } else {
        expect(low).toBeGreaterThan(ground * 0.985);
      }
    });
  }
}

test("yours is kept, there again after a reload, by a paste or a drop too; None takes it off the page and the blur's row with it", async ({
  page,
}) => {
  await open(page, "#overview", "dark", undefined, undefined, false, ON);
  await settings(page);
  const give = async (how: "paste" | "drop", color?: string) =>
    page.evaluate(
      async ([how, data]) => {
        const bytes = Uint8Array.from(atob(data!), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], "a.png", { type: data && "image/png" }));
        const modal = document.querySelector(".modal")!;
        if (how === "drop") {
          modal.dispatchEvent(
            new DragEvent("dragover", { bubbles: true, dataTransfer: dt })
          );
        }
        modal.dispatchEvent(
          how === "paste"
            ? new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: dt,
              })
            : new DragEvent("drop", {
                bubbles: true,
                cancelable: true,
                dataTransfer: dt,
              })
        );
      },
      [how, color ? await picture(page, [color]) : ""] as const
    );
  const middle = () =>
    page.evaluate(() => {
      const el =
        document.querySelector<HTMLCanvasElement>(".backdrop > canvas");
      return el
        ? [
            ...el
              .getContext("2d")!
              .getImageData(el.width / 2, el.height / 2, 1, 1).data,
          ]
        : [0, 0, 0];
    });
  await give("paste", "#ff0000");
  await expect
    .poll(async () => {
      const [r, , b] = await middle();
      return r! > b! + 20;
    })
    .toBe(true);
  await give("drop", "#0000ff");
  await expect
    .poll(async () => {
      const [r, , b] = await middle();
      return b! > r! + 20;
    })
    .toBe(true);
  // What's no picture says so, and the one there stays
  await give("drop");
  await expect(page.locator(".toast")).toContainText("can't read that file");
  // A note never took them, nor does the session wait for one still
  await expect(page.locator(".notebox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("t");
  await expect(page.locator(".dock")).toBeVisible();
  await expect(page.locator(".dock")).not.toHaveClass(/over/);
  await page.keyboard.press("t");
  await page.reload();
  await expect
    .poll(async () => {
      const [r, , b] = await middle();
      return b! > r! + 20;
    })
    .toBe(true);
  await settings(page);
  await pick(page, "None");
  await expect(backdrop(page)).toHaveCount(0);
  await expect(page.getByRole("slider", { name: "Blur" })).toHaveCount(0);
  // Known after a reload with none too, so Yours asks for no file again
  await page.reload();
  await settings(page);
  await pick(page, "Yours");
  await expect(backdrop(page)).toHaveCount(1);
});

test("each of treefy's own by a thumbnail of itself, drawn once a theme; W and S go to them, A and D along them; the one kept as ours is the wood", async ({
  page,
}) => {
  await open(page, "#overview", "dark", undefined, undefined, false, ON);
  await settings(page);
  // But yours, which an earlier check may have kept
  const thumbs = page.locator(
    '.thpick button:not(:has-text("Yours")) .thumb > canvas.in'
  );
  await expect(thumbs).toHaveCount(OURS.length);
  const on = page.locator('.thpick [aria-pressed="true"]');
  await expect(on).toHaveText("The wood");
  // Each its own picture
  const drawn = await thumbs.evaluateAll((all) =>
    all.map((x) => (x as HTMLCanvasElement).toDataURL())
  );
  expect(new Set(drawn).size).toBe(OURS.length);
  // Open again, they're there at once, none drawn again
  await page.evaluate(() => {
    Object.assign(window, { held: 0 });
    const own = CanvasRenderingContext2D.prototype.putImageData;
    CanvasRenderingContext2D.prototype.putImageData = function putImageData(
      ...args: Parameters<typeof own>
    ) {
      (window as unknown as { held: number }).held++;
      return own.apply(this, args);
    } as typeof own;
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("p");
  await expect(thumbs).toHaveCount(OURS.length);
  expect(
    await page.evaluate(() => (window as unknown as { held: number }).held)
  ).toBe(0);
  // By the keys, along them from the one picked
  await on.focus();
  await page.keyboard.press("d");
  await expect(on).toHaveText("The lake");
  await expect(on).toBeFocused();
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("treefy:settings")!).picture
    )
  ).toBe("lake");
});

test("dots and lines are as sharp as the screen whatever the blur, so neither it nor Moving is asked of them; blobs move (ADR-171)", async ({
  page,
}) => {
  await open(page, "#overview", "dark", undefined, undefined, false, {
    ...ON,
    moving: true,
    pictureBlur: 40,
    picture: "dots",
  });
  const canvas = page.locator(".backdrop > canvas").first();
  await expect(canvas).toBeAttached();
  expect(
    await canvas.evaluate(
      (x) => (x as HTMLCanvasElement).width === screen.width * devicePixelRatio
    )
  ).toBe(true);
  await settings(page);
  const rows = page.locator(".srow .sl");
  await expect(rows.filter({ hasText: /^(Blur|Moving)/ })).toHaveCount(0);
  await pick(page, "Blobs");
  await expect(rows.filter({ hasText: /^(Blur|Moving)/ })).toHaveCount(2);
  await expect(page.locator(".backdrop > .moves")).toHaveCount(3);
});

for (const theme of ["dark", "light"] as const) {
  test(`${theme}: each of treefy's own, and all that moves over it, on the side of the light the words need`, async ({
    page,
  }) => {
    for (const [, picture] of OURS) {
      await open(page, "#overview", theme, undefined, undefined, false, {
        moving: true,
        picture,
      });
      // Dots and lines stand still, whatever Moving says
      if (picture === "dots" || picture === "grid") {
        await expect(backdrop(page)).toHaveCount(1);
        await page.waitForTimeout(700);
        await expect(page.locator(".backdrop > .moves")).toHaveCount(0);
      } else {
        await expect(page.locator(".backdrop > .moves").first()).toBeAttached();
      }
      const { low, high, ground } = await lights(page);
      if (theme === "dark") {
        expect(high, picture).toBeLessThan(ground * 1.06);
      } else {
        expect(low, picture).toBeGreaterThan(ground * 0.985);
      }
    }
  });
}

test("paper, rings and silk are SVGs: sharp as the screen, still with Moving off, each sheet moved whole with it; silk alone has no blur (ADR-171)", async ({
  page,
}) => {
  const sheets = page.locator(".backdrop > svg");
  const rows = page.locator(".srow .sl");
  await open(page, "#overview", "dark", undefined, undefined, false, {
    ...ON,
    picture: "paper",
  });
  await expect(sheets).toHaveCount(7);
  await expect(page.locator(".backdrop > .moves")).toHaveCount(0);
  // The deepest sheet that goes has most of the blur, the nearest none
  const soft = () =>
    sheets.evaluateAll((all) =>
      all.map((x) =>
        Number(
          x.querySelector("g[filter]")?.getAttribute("filter")?.slice(5, -3) ??
            0
        )
      )
    );
  const blurs = await soft();
  expect(blurs[1]).toBeGreaterThan(blurs[5]!);
  expect(blurs[6]).toBe(0);
  await settings(page);
  await page.getByRole("switch", { name: "Moving" }).click();
  for (const [what, moved, blur] of [
    ["Paper", 6, 1],
    ["Orbits", 5, 1],
    ["Silk", 2, 0],
  ] as const) {
    await pick(page, what);
    await expect(page.locator(".backdrop")).toHaveCount(1);
    await expect(page.locator(".backdrop > svg.moves")).toHaveCount(moved);
    await expect(rows.filter({ hasText: /^Moving/ })).toHaveCount(1);
    await expect(rows.filter({ hasText: /^Blur/ })).toHaveCount(blur);
    const how = await page.locator(".backdrop > .moves").evaluateAll((all) =>
      all.flatMap((x) =>
        x.getAnimations().map((a) => ({
          by: (a.effect as KeyframeEffect)
            .getKeyframes()
            .every((k) => "transform" in k && !("opacity" in k)),
          from: a.startTime,
          steps: (a.effect as KeyframeEffect)
            .getKeyframes()[0]!
            .easing.startsWith("steps("),
        }))
      )
    );
    expect(how).toHaveLength(moved);
    expect(how.every((x) => x.by && x.steps)).toBe(true);
    expect(new Set(how.map((x) => x.from)).size).toBe(1);
  }
});

for (const colors of ["kiln", "tarn", "sage", "ink"]) {
  test(`${colors}: an SVG's colors are held to the light the words need, by day and by night`, async ({
    page,
  }) => {
    for (const theme of ["dark", "light"] as const) {
      for (const picture of ["paper", "orbits", "silk"]) {
        await open(page, "#overview", theme, undefined, colors, false, {
          moving: true,
          picture,
        });
        await expect(page.locator(".backdrop > .moves").first()).toBeAttached();
        const { low, high, ground } = await lights(page);
        if (theme === "dark") {
          expect(high, picture).toBeLessThan(ground * 1.06);
        } else {
          expect(low, picture).toBeGreaterThan(ground * 0.985);
        }
      }
    }
  });
}

test("moving, off at first: layers that are ready go by a transform and their opacity alone, together, and rest with the window behind, with Reduce motion, and for yours or none", async ({
  page,
}) => {
  await open(page, "#overview", "dark", undefined, undefined, false, ON);
  await expect(backdrop(page)).toHaveCount(1);
  const layers = page.locator(".backdrop > .moves");
  await expect(layers).toHaveCount(0);
  await settings(page);
  const moving = page.getByRole("switch", { name: "Moving" });
  await moving.click();
  await expect(layers).toHaveCount(2);
  const how = () =>
    layers.evaluateAll((all) =>
      all.flatMap((el) =>
        el.getAnimations().map((a) => ({
          moves: [
            ...new Set(
              (a.effect as KeyframeEffect)
                .getKeyframes()
                .flatMap((k) =>
                  Object.keys(k).filter(
                    (x) =>
                      ![
                        "offset",
                        "computedOffset",
                        "easing",
                        "composite",
                      ].includes(x)
                  )
                )
            ),
          ].sort(),
          state: a.playState,
          from: a.startTime,
          steps: (a.effect as KeyframeEffect)
            .getKeyframes()[0]!
            .easing.startsWith("steps("),
        }))
      )
    );
  const at = await how();
  expect(at).toHaveLength(2);
  for (const a of at) {
    expect(a).toMatchObject({
      moves: ["opacity", "transform"],
      state: "running",
      steps: true,
    });
  }
  // From one moment, so the machine draws once for all of them
  expect(at[0]!.from).toBe(at[1]!.from);
  // Behind another window it holds still
  await page.evaluate(() => dispatchEvent(new Event("blur")));
  expect((await how()).map((a) => a.state)).toEqual(["paused", "paused"]);
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  expect((await how()).map((a) => a.state)).toEqual(["running", "running"]);
  // No motion at all, and it isn't there
  await page.getByRole("tab", { name: "Motion and sound" }).click();
  await page.getByRole("switch", { name: "Reduce motion" }).click();
  await expect(layers).toHaveCount(0);
  await expect(backdrop(page)).toHaveCount(1);
  await page.getByRole("tab", { name: "Look" }).click();
  await expect(moving).toBeDisabled();
  await pick(page, "None");
  await expect(moving).toHaveCount(0);
});

test("the settings' search finds it by its blur", async ({ page }) => {
  await open(page, "#overview", "dark", undefined, undefined, false, ON);
  await settings(page);
  await page.keyboard.type("blur");
  await expect(page.locator(".modal .srow")).toHaveText([/^Blur/]);
  await expect(page.locator(".modal .sfound h4:visible")).toHaveText([
    "Background",
  ]);
});

for (const [view, hash] of [
  ["overview", "#overview"],
  ["review", REVIEW],
] as const) {
  for (const [width, height, theme] of [
    [1440, 900, "dark"],
    [1440, 900, "light"],
    [390, 844, "dark"],
  ] as const) {
    test(`${view} at ${width}px, ${theme}, over treefy's own picture`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await open(page, hash, theme, undefined, undefined, true, ON);
      await expect(backdrop(page)).toHaveCount(1);
      await page.waitForTimeout(1500);
      expect(await overflow(page)).toEqual([]);
      await expect(page).toHaveScreenshot(
        `backdrop-${view}-${width}-${theme}.png`
      );
    });
  }
}

for (const picture of ["paper", "orbits", "silk"]) {
  for (const [width, height, theme] of [
    [1440, 900, "dark"],
    [1440, 900, "light"],
    [390, 844, "dark"],
  ] as const) {
    test(`${picture} at ${width}px, ${theme}, as it stands`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await open(page, "#overview", theme, undefined, undefined, true, {
        ...ON,
        picture,
      });
      await expect(backdrop(page)).toHaveCount(1);
      await page.waitForTimeout(900);
      expect(await overflow(page)).toEqual([]);
      // By itself: what the page shows over it has its own checks
      await page.addStyleTag({ content: "#app { visibility: hidden }" });
      await expect(page).toHaveScreenshot(
        `backdrop-${picture}-${width}-${theme}.png`
      );
    });
  }
}
