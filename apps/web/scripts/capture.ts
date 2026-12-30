/**
 * Records the app's pictures into `design/incoming/`: each view as a still (`app-<view>-<theme>.png`, 2560×1600) and a walk through
 * the app as the frames Chromium paints, twice as dense (`app-tour-<theme>/`, 2560×1600 JPEGs and `frames.txt`, saying how long each
 * shows), light and dark. `pnpm --filter @orkide/web media` turns them into the README's pictures and its animated walk.
 *
 * It is this checkout's app, `treefy app`, on shoebox: a made-up workspace of two repos and a stand-in for `gh`, with what its agents
 * wrote and a review session (scripts/preview/shoebox.ts), in a temporary folder that is gone afterwards.
 *
 * Run: `pnpm --filter @orkide/web capture` (Playwright's Chromium, headless; Bun runs the app, which it builds first when it's old).
 */
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { chromium } from "@playwright/test";
import type { Browser, Locator, Page } from "@playwright/test";

const incoming = path.resolve(import.meta.dirname, "../../../design/incoming");
const root = path.resolve(import.meta.dirname, "../../..");
const size = { height: 800, width: 1280 };
const themes = ["light", "dark"] as const;

/** The change the pictures read: a branch of both repos. */
const CHANGE = "entry=branch:wt/patient-uploads";

/** treefy app on the sample, from this checkout: its link, and how to stop it. */
const serve = async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "treefy-capture-"));
  // Nothing of this machine's: its own settings and store
  const own = {
    ...process.env,
    XDG_CONFIG_HOME: path.join(dir, "config"),
    XDG_DATA_HOME: path.join(dir, "data"),
  };
  const { gh, top } = JSON.parse(
    execFileSync("bun", [path.join(root, "scripts/preview/shoebox.ts"), dir], {
      encoding: "utf-8",
      env: own,
    })
  ) as { gh: string; top: string };
  const app = spawn(
    "bun",
    [path.join(root, "apps/cli/treefy.ts"), "app", "--no-open", "--port", "0"],
    {
      cwd: top,
      env: { ...own, PATH: `${gh}:${process.env.PATH}` },
      stdio: ["ignore", "pipe", "inherit"],
    }
  );
  process.once("exit", () => app.kill());
  // Its link is the first thing it says
  const [said] = (await once(app.stdout, "data", {
    signal: AbortSignal.timeout(60_000),
  })) as [Buffer];
  return {
    link: String(said).trim(),
    stop: async () => {
      app.kill();
      await rm(dir, { force: true, recursive: true });
    },
  };
};
/** Runs in the page before its own scripts: the app's tour offered already, and the review session folded until its picture. */
const stage = () => {
  localStorage.setItem("treefy:settings", JSON.stringify({ toured: true }));
  localStorage.setItem("treefy:session-open", "false");
};

/** Runs in the page: a pointer drawn where the mouse is, and a ring where it presses, since a headless recording shows none. */
const pointer = () =>
  addEventListener("DOMContentLoaded", () => {
    const arrow = document.createElement("div");
    arrow.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L9.6 19z" fill="#16161a" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const ring = document.createElement("div");
    for (const [element, css] of [
      [arrow, "filter:drop-shadow(0 1px 2px rgb(0 0 0 / 35%))"],
      [
        ring,
        "width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid rgb(80 110 255 / 90%);opacity:0",
      ],
    ] as const) {
      element.style.cssText = `position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-99px,-99px);${css}`;
      document.documentElement.append(element);
    }
    let at = { x: -99, y: -99 };
    addEventListener(
      "mousemove",
      (event) => {
        at = { x: event.clientX, y: event.clientY };
        arrow.style.transform = `translate(${at.x - 4}px,${at.y - 3}px)`;
      },
      true
    );
    addEventListener(
      "mousedown",
      () => {
        ring.animate(
          [
            {
              opacity: 1,
              transform: `translate(${at.x}px,${at.y}px) scale(0.4)`,
            },
            {
              opacity: 0,
              transform: `translate(${at.x}px,${at.y}px) scale(1.25)`,
            },
          ],
          { duration: 450, easing: "ease-out" }
        );
      },
      true
    );
  });

const tab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Views" })
    .getByRole("button", { name: new RegExp(`^${name}`, "u") });
const pause = (page: Page, ms: number) => page.waitForTimeout(ms);

/** The app loaded, drawn and settled, on Overview. */
const load = async (page: Page, link: string) => {
  await page.goto(`${link}#overview`, { timeout: 90_000, waitUntil: "load" });
  await page
    .getByRole("heading", { level: 1, name: "shoebox" })
    .waitFor({ timeout: 30_000 });
  // Its PRs and the numbers beside them, read once the page is up
  await page.getByText("Upload progress").first().waitFor();
  await pause(page, 2500);
};
/** Goes to a view as a link does. */
const to = async (page: Page, hash: string) => {
  await page.evaluate((next) => {
    location.hash = next;
  }, hash);
  await pause(page, 1800);
};

/** Moves the pointer to an element in steps, as a hand would, wheeling its pane until it's in view, then presses it. */
const glide = async (page: Page, target: Locator) => {
  let box = await target.boundingBox({ timeout: 5000 });
  if (box && box.y > size.height * 0.75) {
    await page.mouse.move(box.x + box.width / 2, size.height * 0.6, {
      steps: 16,
    });
    for (
      let turn = 0;
      turn < 12 && box && box.y > size.height * 0.6;
      turn += 1
    ) {
      // oxlint-disable-next-line no-await-in-loop -- a wheel turns one notch after another, the target measured each time.
      await page.mouse.wheel(0, 140);
      // oxlint-disable-next-line no-await-in-loop -- as above.
      await pause(page, 90);
      // oxlint-disable-next-line no-await-in-loop -- as above.
      box = await target.boundingBox();
    }
  }
  if (!box) {
    throw new Error(`nothing to press: ${target}`);
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
    steps: 16,
  });
  await pause(page, 160);
  await page.mouse.down();
  await page.mouse.up();
};

/** Each still: how to reach its view from Overview. */
const stills: Record<string, (page: Page) => Promise<void>> = {
  diff: async (page) => {
    // Both repos' files in one list, the first card marked as Space marks it: folded shut, the next one picked
    await to(page, `#diff?${CHANGE}`);
    await page.keyboard.press("Space");
    await pause(page, 1200);
  },
  docs: async (page) => {
    // With the change picked, so the docs it changes are lit
    await to(page, `#review?${CHANGE}`);
    await tab(page, "Docs").click();
    await pause(page, 2500);
  },
  files: async (page) => {
    await to(page, `#files?${CHANGE}&side=head&file=phone/src/retry.ts`);
    await pause(page, 600);
  },
  overview: async (page) => {
    await pause(page, 600);
  },
  prs: async (page) => {
    await tab(page, "PRs").click();
    // The phone's: a PR stacked on another
    await page.getByText("#42 Show how far an upload is").first().click();
    await pause(page, 2500);
  },
  review: async (page) => {
    await to(page, `#review?${CHANGE}`);
    await row(page, "2. send it").click();
    await pause(page, 1200);
  },
  session: async (page) => {
    await to(page, `#review?${CHANGE}`);
    await page.keyboard.press("t");
    await pause(page, 900);
  },
  wizard: async (page) => {
    await to(page, `#wizard?${CHANGE}`);
    await page.locator(".wi", { hasText: "Two sends of one photo" }).click();
    await pause(page, 1500);
  },
};
const row = (page: Page, name: string) =>
  page.locator(".onerow", { hasText: name }).first();

/** A walk through the app: what's next, a change of two repos by its flows, checked off, its tour, then file by file, and a note. */
const walk = async (page: Page) => {
  await page.mouse.move(size.width * 0.62, size.height * 0.4);
  await pause(page, 1500);
  await glide(page, page.locator('[data-work="wt/patient-uploads"] .mo-main'));
  await pause(page, 1800);
  await glide(page, row(page, "wait twice as long each time"));
  await pause(page, 2000);
  await page.keyboard.press("Space");
  await pause(page, 1600);
  await glide(page, row(page, "HEAD"));
  await pause(page, 2000);
  await glide(page, tab(page, "Wizard"));
  await pause(page, 1500);
  await glide(page, page.locator(".wi", { hasText: "Two sends of one photo" }));
  await pause(page, 2200);
  await glide(page, tab(page, "Diff"));
  await pause(page, 1800);
  await page.keyboard.press("f");
  await pause(page, 600);
  await page.keyboard.type("Lock the draft while it's added to.", {
    delay: 26,
  });
  await pause(page, 500);
  await page.keyboard.press("Enter");
  await pause(page, 1500);
};

const shoot = async (
  browser: Browser,
  theme: (typeof themes)[number],
  link: string
) => {
  const context = await browser.newContext({
    colorScheme: theme,
    deviceScaleFactor: 2,
    viewport: size,
  });
  await context.addInitScript(stage);
  const page = await context.newPage();
  for (const [view, reach] of Object.entries(stills)) {
    // oxlint-disable-next-line no-await-in-loop -- one view after another, each from a fresh load of the same page.
    await load(page, link);
    // oxlint-disable-next-line no-await-in-loop -- as above.
    await reach(page);
    // oxlint-disable-next-line no-await-in-loop -- as above.
    await page.screenshot({
      path: path.join(incoming, `app-${view}-${theme}.png`),
    });
  }
  await context.close();
};

/**
 * The walk, as the frames Chromium paints it (its screencast), at twice the density: each frame as it was painted, and how long it
 * stayed, so the encoder places each at its time. A recorded video would be smaller, but its encoder smears text.
 */
const record = async (
  browser: Browser,
  theme: (typeof themes)[number],
  link: string
) => {
  const dir = path.join(incoming, `app-tour-${theme}`);
  await rm(dir, { force: true, recursive: true });
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({
    colorScheme: theme,
    deviceScaleFactor: 2,
    viewport: size,
  });
  await context.addInitScript(stage);
  await context.addInitScript(pointer);
  const page = await context.newPage();
  await load(page, link);
  const cdp = await context.newCDPSession(page);
  const frames: { file: string; at: number }[] = [];
  const saving: Promise<void>[] = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = `${String(frames.length).padStart(5, "0")}.jpg`;
    frames.push({ at: metadata.timestamp ?? Date.now() / 1000, file });
    saving.push(writeFile(path.join(dir, file), Buffer.from(data, "base64")));
    void cdp.send("Page.screencastFrameAck", { sessionId });
  });
  await cdp.send("Page.startScreencast", {
    everyNthFrame: 1,
    format: "jpeg",
    maxHeight: size.height * 2,
    maxWidth: size.width * 2,
    quality: 92,
  });
  await walk(page);
  const end = Date.now() / 1000;
  await cdp.send("Page.stopScreencast");
  await Promise.all(saving);
  await context.close();
  // ffconcat: each frame for as long as it stayed; the last one twice, so its duration counts
  const lines = frames.flatMap((frame, i) => [
    `file '${frame.file}'`,
    `duration ${((frames[i + 1]?.at ?? end) - frame.at).toFixed(4)}`,
  ]);
  const last = frames.at(-1);
  await writeFile(
    path.join(dir, "frames.txt"),
    `ffconcat version 1.0\n${[...lines, last ? `file '${last.file}'` : ""].join("\n")}\n`
  );
};

await mkdir(incoming, { recursive: true });
const browser = await chromium.launch({ headless: true });
for (const theme of themes) {
  // A sample of its own for each, so none shows what was marked for another
  for (const each of [shoot, record]) {
    // oxlint-disable-next-line no-await-in-loop -- one at a time keeps the machine unhurried, which the walk's frames show.
    const { link, stop } = await serve();
    // oxlint-disable-next-line no-await-in-loop -- as above.
    await each(browser, theme, link);
    // oxlint-disable-next-line no-await-in-loop -- as above.
    await stop();
  }
}
await browser.close();
process.stdout.write(
  "capture: the app's stills and its walk, light and dark\n"
);
