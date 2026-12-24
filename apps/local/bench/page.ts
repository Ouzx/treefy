import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Opens the app's page in a headless Chromium at 1440 by 900, set as a person who took the tour left it, with the bell on when
 * `bell` says so; `errors` holds what it threw.
 */
export async function opened(link: string, bell = false) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript((bell) => {
    if (!localStorage.getItem("treefy:settings")) {
      localStorage.setItem("treefy:settings", JSON.stringify({ toured: true }));
      localStorage.setItem("treefy:session-open", "false");
      localStorage.setItem("treefy:project", JSON.stringify("harbor"));
      localStorage.setItem("treefy:turns", String(bell));
    }
  }, bell);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${link}#overview`);
  return { browser, page, errors };
}

/** Goes to a route as a link in the page would, and waits for what `ready` names: how long it took, in ms, to the frame that shows it. */
export const timed = (page: Page, hash: string, ready: string) =>
  page.evaluate(
    ([hash, ready]) =>
      new Promise<number>((done, failed) => {
        const from = performance.now();
        const look = () => {
          const el = document.querySelector(ready);
          if (el && el.getClientRects().length) {
            // The frame after it is there has drawn it
            requestAnimationFrame(() => done(performance.now() - from));
          } else if (performance.now() - from > 60_000) {
            failed(new Error(`${hash}: no ${ready} in a minute`));
          } else {
            requestAnimationFrame(look);
          }
        };
        location.hash = hash;
        requestAnimationFrame(look);
      }),
    [hash, ready] as const
  );

/** The page's own time on its main thread so far, in ms, and what it holds once collected: its heap in MB, its nodes and listeners. */
export async function costs(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const read = async () => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    return (name: string) => metrics.find((m) => m.name === name)!.value;
  };
  return {
    busy: async () => (await read())("TaskDuration") * 1000,
    held: async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      const of = await read();
      return {
        heap: of("JSHeapUsedSize") / 1e6,
        nodes: of("Nodes"),
        listeners: of("JSEventListeners"),
      };
    },
  };
}

/** Puts the tab in the background or back, as the page is told of it: a headless Chromium keeps every tab in front. */
export const hidden = (page: Page, on: boolean) =>
  page.evaluate((on) => {
    const state = on ? "hidden" : "visible";
    Object.defineProperty(document, "visibilityState", {
      value: state,
      configurable: true,
    });
    Object.defineProperty(document, "hidden", {
      value: on,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, on);

/** The frames of a scroll through the pane that holds `inside`, 400 px a frame for `ms`: the slow one of twenty, in ms. */
export const scrolled = (page: Page, inside: string, ms = 3000) =>
  page.evaluate(
    ([inside, ms]) =>
      new Promise<number>((done) => {
        let el = document.querySelector<HTMLElement>(inside)!;
        while (
          el.scrollHeight <= el.clientHeight ||
          !/auto|scroll/.test(getComputedStyle(el).overflowY)
        ) {
          el = el.parentElement!;
        }
        const out: number[] = [];
        let last = performance.now();
        const end = last + ms;
        const step = (now: number) => {
          out.push(now - last);
          last = now;
          el.scrollBy(0, 400);
          if (now < end) {
            requestAnimationFrame(step);
          } else {
            const sorted = out.slice(2).sort((a, b) => a - b);
            done(sorted[Math.floor(sorted.length * 0.95)]!);
          }
        };
        requestAnimationFrame(step);
      }),
    [inside, ms] as const
  );

/** A press on what `on` names, to the frame after it, in ms. */
export const pressed = (page: Page, on: string) =>
  page.evaluate(
    (on) =>
      new Promise<number>((done) => {
        const from = performance.now();
        document.querySelector<HTMLElement>(on)!.click();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => done(performance.now() - from))
        );
      }),
    on
  );
