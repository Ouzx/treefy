/**
 * Records the app's pictures from the public preview of a sample repo (https://treefy.ouzx.me/try/hyper-sync) into
 * `design/incoming/`: each view as a still (`app-<view>-<theme>.png`, 2560×1600) and a walk through the app as the frames Chromium
 * paints, twice as dense (`app-tour-<theme>/`, 2560×1600 JPEGs and `frames.txt`, saying how long each shows), light and dark.
 * `pnpm --filter @orkide/web media` turns them into the README's pictures and its animated walk.
 *
 * The preview is the real app on a public sample's data. A made-up review session and a made-up agent tour are added in this
 * headless browser only, so the session and the Wizard have something to show; the page and its policy stay as served.
 *
 * Run: `pnpm --filter @orkide/web capture` (Playwright's Chromium, headless; needs the network). `TREEFY_PREVIEW=<url>` records
 * another page of the app instead, such as a snapshot built locally with `scripts/preview/publish.sh --no-upload`.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { chromium } from "@playwright/test";
import type { Browser, Locator, Page } from "@playwright/test";

const incoming = path.resolve(import.meta.dirname, "../../../design/incoming");
// TREEFY_PREVIEW points it at a local build of the snapshot, to record an app that is not live yet
const preview =
  process.env.TREEFY_PREVIEW ?? "https://treefy.ouzx.me/try/hyper-sync";
const size = { height: 800, width: 1280 };
const themes = ["light", "dark"] as const;

/** The tour an agent could have written for the sample's ctl-toggle change, its anchors checked against that review. */
const tour = {
  entry: "branch:ctl-toggle",
  intro:
    "One request turns the lights off, or back on with the last effect. The daemon's side first, then the three clients that send it.",
  steps: [
    {
      at: { doc: "docs/settings.md", node: "Toggle" },
      text: "The daemon answers `Toggle`: off when anything runs, else the effect the status kept. Check that a Toggle before any effect starts screen sync.",
      title: "The request",
    },
    {
      at: { doc: "docs/daemon.md", node: "one effect at a time" },
      text: "Each effect that isn't off is kept in the status as it starts. Check that off itself is never kept.",
      title: "What it turns back on",
    },
    {
      at: { file: "src/daemon/state.rs", lines: [130, 139] },
      text: "The field the status keeps. No node explains this hunk yet; the flag is answered in the PR body.",
      title: "The kept effect",
    },
    {
      at: { doc: "docs/widget.md", node: "click" },
      text: "A click sends Toggle now, instead of switching the mode itself.",
      title: "The tray icon",
    },
    {
      at: { doc: "docs/widget.md", node: "the switch" },
      text: "Shown at once, then sent with `ctl toggle`: the daemon decides what comes back.",
      title: "The widget's switch",
    },
  ],
  title: "Toggle, from every client",
  written: "2026-11-29T09:00:00Z",
};

/** A review session on that change: a question the agent answered, a must-fix and an FYI. */
const minutesAgo = (n: number) =>
  new Date(Date.now() - n * 60_000).toISOString();
const notes = [
  {
    at: { doc: "docs/settings.md", node: "Toggle" },
    created: minutesAgo(42),
    entry: tour.entry,
    id: "demo-question",
    kind: "question",
    reply: "Screen sync, as the node's note says. A test covers it now.",
    resolved: minutesAgo(31),
    session: "demo",
    text: "What does Toggle turn on when nothing ran since the daemon started?",
  },
  {
    at: { file: "src/daemon/state.rs", lines: [130, 139] },
    created: minutesAgo(38),
    entry: tour.entry,
    id: "demo-must-fix",
    kind: "must-fix",
    session: "demo",
    text: "No node explains the kept effect: name it under *one effect at a time*.",
  },
  {
    at: { doc: "docs/widget.md", node: "the switch" },
    created: minutesAgo(35),
    entry: tour.entry,
    id: "demo-fyi",
    kind: "fyi",
    session: "demo",
    text: "The switch can flick back for a moment on a slow daemon. Fine for now.",
  },
];

/** Runs in the page before its own scripts: the tour joins the snapshot's data as it's set, and the session is seeded. */
const stage = (data: { notes: typeof notes; tour: typeof tour }) => {
  let kept: { projects: Record<string, { tours: Record<string, unknown> }> };
  Object.defineProperty(window, "TREEFY_SNAPSHOT", {
    configurable: true,
    get: () => kept,
    set(value: typeof kept) {
      const [project] = Object.values(value.projects);
      if (project) {
        project.tours[data.tour.entry] = data.tour;
      }
      kept = value;
    },
  });
  // The project by the page's name: /try/hyper-sync live, hyper-sync.html as a local build serves it
  const name = location.pathname
    .split("/")
    .pop()
    ?.replace(/\.html$/u, "");
  localStorage.setItem(`treefy:notes:${name}`, JSON.stringify(data.notes));
  localStorage.setItem(`treefy:session:${name}`, "demo");
  // The preview's banner closed, as a visitor closes it, so the pictures show the app alone (src/modules/preview/banner.ts)
  sessionStorage.setItem("treefy-try", "closed");
  // The app's own tour offered already: its offer would sit in the pictures, and a press outside it only closes it
  localStorage.setItem("treefy:settings", JSON.stringify({ toured: true }));
  // Each picture starts with the review session folded: the one that shows it opens it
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
const exact = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).first();
const pause = (page: Page, ms: number) => page.waitForTimeout(ms);

/** The preview loaded, drawn and settled. */
const load = async (page: Page) => {
  await page.goto(preview, { timeout: 90_000, waitUntil: "load" });
  await page
    .getByRole("heading", { level: 1, name: "hyper-sync" })
    .waitFor({ timeout: 30_000 });
  await pause(page, 1200);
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

/** The flow a change touches, one of its nodes picked: its code beside it. */
const pickNode = async (page: Page) => {
  await tab(page, "Review").click();
  await pause(page, 1200);
  // The root tree's panel, folded at some widths: its flows come back beside the flow, when they aren't there already
  if (!(await exact(page, "Settings").isVisible())) {
    await page.getByRole("button", { name: "The root tree's panel" }).click();
    await pause(page, 600);
  }
  await exact(page, "Settings").click();
  await pause(page, 800);
  await exact(page, "Toggle").click();
  await pause(page, 1200);
};

/** Each still: how to reach its view from the Overview. */
const stills: Record<string, (page: Page) => Promise<void>> = {
  diff: async (page) => {
    // The change file by file, its first card marked as Space marks it: folded shut, the next one picked
    await tab(page, "Diff").click();
    await pause(page, 1500);
    await page.keyboard.press(" ");
    await pause(page, 1200);
  },
  docs: async (page) => {
    await tab(page, "Docs").click();
    await pause(page, 2500);
  },
  files: async (page) => {
    // From the change's review, so Files reads its files as the change leaves them
    await tab(page, "Review").click();
    await pause(page, 1200);
    await tab(page, "Files").click();
    await page.getByPlaceholder("Filter").fill("ipc.rs");
    await exact(page, "ipc.rs").click();
    await pause(page, 1000);
    // The request the change adds, in the middle, the pointer on it to show the nodes that hold it. Files draws only the lines near
    // its view, so it's scrolled to until it's drawn
    const line = exact(page, "IpcRequest::Toggle => {");
    await page.mouse.move(size.width * 0.6, size.height * 0.5);
    for (let turn = 0; turn < 40; turn += 1) {
      // oxlint-disable-next-line no-await-in-loop -- a wheel turns one notch after another, the line looked for each time.
      if (await line.count()) {
        break;
      }
      // oxlint-disable-next-line no-await-in-loop -- as above.
      await page.mouse.wheel(0, 400);
      // oxlint-disable-next-line no-await-in-loop -- as above.
      await pause(page, 60);
    }
    await line.scrollIntoViewIfNeeded();
    await pause(page, 600);
    await line.hover();
    await pause(page, 900);
  },
  overview: async (page) => {
    await pause(page, 600);
  },
  prs: async (page) => {
    await tab(page, "PRs").click();
    await pause(page, 2500);
  },
  review: pickNode,
  session: async (page) => {
    await pickNode(page);
    await page.getByRole("button", { name: /^Talk to your agent/u }).click();
    await pause(page, 700);
    await page.locator(".dock .dockl").evaluate((list) => list.scrollTo(0, 0));
    await pause(page, 500);
  },
  wizard: async (page) => {
    await tab(page, "Wizard").click();
    await pause(page, 1800);
  },
};

/** A walk through the app: the inbox, a change by its flows, the PR atlas, the docs' atlas, the agent's tour, the session. */
const walk = async (page: Page) => {
  await page.mouse.move(size.width * 0.62, size.height * 0.4);
  await pause(page, 1500);
  await glide(page, tab(page, "Review"));
  await pause(page, 1200);
  if (!(await exact(page, "Settings").isVisible())) {
    await glide(
      page,
      page.getByRole("button", { name: "The root tree's panel" })
    );
    await pause(page, 700);
  }
  await glide(page, exact(page, "Settings"));
  await pause(page, 800);
  await glide(page, exact(page, "Toggle"));
  await pause(page, 2300);
  await glide(page, tab(page, "PRs"));
  await pause(page, 2200);
  await glide(page, tab(page, "Docs"));
  await pause(page, 2000);
  await glide(page, tab(page, "Wizard"));
  await pause(page, 1700);
  await glide(
    page,
    page.getByRole("button", { name: /^Mark reviewed, next/u })
  );
  await pause(page, 1500);
  await glide(page, page.getByRole("button", { name: /^Talk to your agent/u }));
  await pause(page, 700);
  await page.keyboard.type("Add a test for Toggle before any effect ran.", {
    delay: 26,
  });
  await page.keyboard.press("Enter");
  await pause(page, 2000);
};

const shoot = async (browser: Browser, theme: (typeof themes)[number]) => {
  const context = await browser.newContext({
    colorScheme: theme,
    deviceScaleFactor: 2,
    viewport: size,
  });
  await context.addInitScript(stage, { notes, tour });
  const page = await context.newPage();
  for (const [view, reach] of Object.entries(stills)) {
    // oxlint-disable-next-line no-await-in-loop -- one view after another, each from a fresh load of the same page.
    await load(page);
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
const record = async (browser: Browser, theme: (typeof themes)[number]) => {
  const dir = path.join(incoming, `app-tour-${theme}`);
  await rm(dir, { force: true, recursive: true });
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({
    colorScheme: theme,
    deviceScaleFactor: 2,
    viewport: size,
  });
  await context.addInitScript(stage, { notes, tour });
  await context.addInitScript(pointer);
  const page = await context.newPage();
  await load(page);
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
  // oxlint-disable-next-line no-await-in-loop -- one theme at a time keeps the machine and the preview unhurried.
  await shoot(browser, theme);
  // oxlint-disable-next-line no-await-in-loop -- as above.
  await record(browser, theme);
}
await browser.close();
process.stdout.write(
  "capture: the app's stills and its walk, light and dark\n"
);
