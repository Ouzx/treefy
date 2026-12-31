/**
 * Records the app's pictures into `design/incoming/`: each view as a still (`app-<view>-<theme>.png`, 2560×1600) and a walk through
 * the app as the frames Chromium paints, twice as dense (`app-tour-<theme>/`, 2560×1600 JPEGs and `frames.txt`, saying how long each
 * shows), light and dark. `pnpm --filter @orkide/web media` turns them into the README's pictures and its animated walk.
 *
 * It is this checkout's app, `treefy app`, on treefy's samples (github.com/Ouzx/treefy-samples): four small projects with their PRs,
 * tours, notes and checks. Their own `./demo --make` lays out a copy in a temporary folder that is gone afterwards, with a stand-in for
 * `gh`, so the pictures are the same each time but for their dates. They are cloned from GitHub, or read from the folder
 * TREEFY_SAMPLES names.
 *
 * Run: `pnpm --filter @orkide/web capture` (Playwright's Chromium, headless; Bun runs the app, which it builds first when it's old).
 */
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { chromium } from "@playwright/test";
import type { Browser, Locator, Page } from "@playwright/test";

const incoming = path.resolve(import.meta.dirname, "../../../design/incoming");
const root = path.resolve(import.meta.dirname, "../../..");
const size = { height: 800, width: 1280 };
const themes = ["light", "dark"] as const;
/** The views named on the command line, `tour` the walk; all of them with none. */
const only =
  process.argv.length > 2 ? new Set(process.argv.slice(2)) : undefined;

/** The change the pictures read: one over two repos, its checks green, with the letter's words given away in it. */
const CHANGE = "entry=branch:wt/night-flights";

const SAMPLES = "https://github.com/Ouzx/treefy-samples";
const work = mkdtempSync(path.join(tmpdir(), "treefy-capture-"));
process.once("exit", () => rmSync(work, { force: true, recursive: true }));
/** Ends the run with a sentence, no stack: what's wrong and what to do. */
const stop = (why: string): never => {
  process.stderr.write(`capture: ${why}\n`);
  process.exit(1);
};
/** The samples, with their history: the folder TREEFY_SAMPLES names, else a clone from GitHub for this run. */
const samples = path.resolve(
  process.env.TREEFY_SAMPLES ?? path.join(work, "samples")
);
if (!process.env.TREEFY_SAMPLES) {
  try {
    execFileSync("git", [
      "clone",
      "--quiet",
      "--recurse-submodules",
      SAMPLES,
      samples,
    ]);
  } catch {
    stop(
      `the samples couldn't be cloned from ${SAMPLES}. Clone them yourself, with --recurse-submodules, and name the folder: TREEFY_SAMPLES=<folder>`
    );
  }
}
if (!existsSync(path.join(samples, "demo"))) {
  stop(
    `no treefy-samples in ${samples}: TREEFY_SAMPLES names a clone of ${SAMPLES}, made with --recurse-submodules`
  );
}

/** treefy app on a fresh copy of the samples, from this checkout: its link, and how to stop it. */
const serve = async () => {
  const dir = mkdtempSync(path.join(work, "copy-"));
  const at = JSON.parse(
    execFileSync(path.join(samples, "demo"), ["--make", dir], {
      encoding: "utf-8",
    })
  ) as { config: string; data: string; gh: string; top: string };
  const app = spawn(
    "bun",
    [path.join(root, "apps/cli/treefy.ts"), "app", "--no-open", "--port", "0"],
    {
      cwd: at.top,
      // Nothing of this machine's: its own settings and store, and its own gh
      env: {
        ...process.env,
        PATH: `${at.gh}:${process.env.PATH}`,
        XDG_CONFIG_HOME: at.config,
        XDG_DATA_HOME: at.data,
      },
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
    end: async () => {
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
    .getByRole("heading", { level: 1, name: "treefy-samples" })
    .waitFor({ timeout: 30_000 });
  // Its PRs and the numbers beside them, read once the page is up
  await page.getByText("Peak forecast").first().waitFor();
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

const row = (page: Page, name: string) =>
  page.locator(".onerow", { hasText: name }).first();
const step = (page: Page, name: string) =>
  page.locator(".wi", { hasText: name }).first();

const overview = (page: Page) => pause(page, 600);
/** Each still but Overview's: how to reach its view from Overview. */
const stills: Record<string, (page: Page) => Promise<void>> = {
  diff: async (page) => {
    // A change read once that has changed since: what's new alone, old beside new
    await to(page, "#diff?entry=branch:wt/polars");
    await pause(page, 1500);
  },
  docs: async (page) => {
    // With the change picked, so the docs it changes are lit
    await to(page, `#review?${CHANGE}`);
    await tab(page, "Docs").click();
    await page.mouse.move(size.width * 0.4, size.height - 20);
    await pause(page, 2500);
  },
  files: async (page) => {
    // A picture a change draws anew, before and after
    await to(
      page,
      "#files?entry=branch:wt/airmail&side=head&file=homing/public/stamp.svg"
    );
    await pause(page, 1500);
  },
  prs: async (page) => {
    // homing's: a PR stacked on another, its check failing
    await tab(page, "PRs").click();
    await page.getByText("#5 Show where it sleeps").first().click();
    await pause(page, 1500);
    await page.getByRole("button", { name: /fit/iu }).first().click();
    await page.mouse.move(size.width * 0.4, size.height - 20);
    await pause(page, 1500);
  },
  review: async (page) => {
    await to(page, `#review?${CHANGE}`);
    await row(page, "Say what anyone may know").click();
    await page.mouse.move(size.width * 0.6, size.height - 4);
    await pause(page, 2500);
  },
  session: async (page) => {
    await to(page, `#review?${CHANGE}`);
    await row(page, "How long until we look again").click();
    await page.keyboard.press("t");
    await pause(page, 900);
    // From its first notes: a question the agent answered, and a must-fix
    await page
      .getByText("The loft tells us when it wakes")
      .last()
      .scrollIntoViewIfNeeded();
    await pause(page, 900);
  },
  wizard: async (page) => {
    await to(page, `#wizard?${CHANGE}`);
    await step(page, "What goes out to homing").click();
    await page.mouse.move(size.width * 0.6, size.height * 0.6);
    await pause(page, 600);
    // Down to the line, its step's words still over it
    await page.mouse.wheel(0, 190);
    await page.mouse.move(size.width * 0.6, size.height - 4);
    await pause(page, 2000);
  },
};

/** A walk through the app: what's next, a change over two repos on its agent's tour, the line its checks missed, and a note on it. */
const walk = async (page: Page) => {
  await page.mouse.move(size.width * 0.62, size.height * 0.4);
  await pause(page, 1500);
  await glide(page, page.locator('[data-work="wt/night-flights"] .mo-main'));
  await pause(page, 1600);
  await glide(page, tab(page, "Wizard"));
  await pause(page, 1500);
  await glide(page, step(page, "What goes out to homing"));
  await pause(page, 1600);
  // Down to its code: the whole stored letter in the answer
  const line = page.locator(".cl, tr", { hasText: "db.Letter" }).first();
  await glide(page, line);
  await pause(page, 1500);
  await page.keyboard.press("f");
  await pause(page, 600);
  await page.keyboard.type(
    "Its words go out before it lands. Only id and left.",
    {
      delay: 26,
    }
  );
  await pause(page, 600);
  await page.keyboard.press("Enter");
  await pause(page, 1500);
  await glide(page, tab(page, "Review"));
  await pause(page, 1800);
  await glide(page, tab(page, "Diff"));
  await pause(page, 2200);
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
  for (const [view, reach] of [
    // Before the others: a change once opened is no longer new there
    ["overview", overview] as const,
    ...Object.entries(stills),
  ]) {
    if (only && !only.has(view)) {
      continue;
    }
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
  for (const each of [shoot, ...(!only || only.has("tour") ? [record] : [])]) {
    // oxlint-disable-next-line no-await-in-loop -- one at a time keeps the machine unhurried, which the walk's frames show.
    const { end, link } = await serve();
    // oxlint-disable-next-line no-await-in-loop -- as above.
    await each(browser, theme, link);
    // oxlint-disable-next-line no-await-in-loop -- as above.
    await end();
  }
}
await browser.close();
process.stdout.write(
  "capture: the app's stills and its walk, light and dark\n"
);
