import type { Page } from "@playwright/test";

/**
 * Opens the app at a route, in a theme, with its tour offered already and the review session folded, at a time that never moves, or
 * not `fixed`, on the browser's own timers: a fixed clock runs each frame's callbacks as timers of its own, apart from the frame; on a
 * project the server serves, else the one it started with; in a color theme, else treefy's; with no picture behind it, and with `more`
 * settings, the whole file's by default.
 */
export async function open(
  page: Page,
  hash: string,
  theme: "light" | "dark" = "dark",
  project?: string,
  colors?: string,
  fixed = true,
  // The checks before round 17 read a card as the whole file, its default then
  more: Record<string, unknown> = { lines: "whole" }
) {
  const link = process.env.TREEFY_E2E_URL!;
  if (fixed) {
    await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));
  }
  await page.goto(link);
  // Once the app has written the project in this step's history: Chromium loses a step that comes in the same moment
  await page.waitForFunction(() => history.state?.project);
  await page.evaluate(
    ([theme, colors, more]) => {
      localStorage.setItem(
        "treefy:settings",
        JSON.stringify({
          toured: true,
          theme,
          colors,
          picture: "none",
          ...more,
        })
      );
      localStorage.setItem("treefy:session-open", "false");
    },
    [theme, colors, more] as const
  );
  // Its project named in the link, as treefy app names one: a tab reloaded stays in its own
  await page.goto(
    `${link.replace(/\?.*$/, "")}${project ? `?project=${encodeURIComponent(project)}` : ""}${hash}`
  );
  await page.reload();
  await page.locator(".topbar").waitFor();
  await page.waitForTimeout(800);
}

/**
 * Waits till nothing on the page is on its way to its place: a view comes in from 6 px lower, later than `open` waits on a busy machine,
 * and where something is measured before that is no place to hold it to. What never ends, as a picture that moves, isn't waited for.
 */
export const still = (page: Page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState !== "running" ||
          a.effect?.getComputedTiming().endTime === Infinity
      )
  );

/**
 * Waits till the page rests: its address and the scroll of all its panes the same for 20 frames. Not by the clock, as a busy machine may
 * draw no frame for as long as any wait, and a glide looked at twice then seems over.
 */
export const rests = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        let [was, held] = ["", 0];
        const frame = () => {
          const now = [
            location.hash,
            ...[...document.querySelectorAll("*")].map((x) => x.scrollTop),
          ].join(" ");
          held = now === was ? held + 1 : 0;
          was = now;
          if (held < 20) {
            requestAnimationFrame(frame);
          } else {
            done();
          }
        };
        frame();
      })
  );

/** What sticks out of the window, past what clips it: none on a page laid out right. */
export const overflow = (page: Page) =>
  page.evaluate(() => {
    const w = innerWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > w + 1) {
      out.push(`the page is ${document.documentElement.scrollWidth}px wide`);
    }
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right <= w + 2) {
        continue;
      }
      let clipped = false;
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (
          getComputedStyle(p).overflowX !== "visible" &&
          p.getBoundingClientRect().right <= w + 1
        ) {
          clipped = true;
          break;
        }
      }
      if (!clipped) {
        out.push(
          `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} reaches ${Math.round(r.right)}px`
        );
      }
    }
    return [...new Set(out)].slice(0, 5);
  });

/**
 * Waits till what `el` holds is drawn to its end: its code, a card's or a file's, in its colors, which a worker finds when it has the
 * time, and nothing put in or taken out for half a second.
 */
export async function drawn(page: Page, el: string) {
  // A busy machine has it later than the page: till then there's nothing to be uncolored
  await page.locator(el).first().waitFor();
  await page.waitForFunction(
    (el) =>
      [
        ...document.querySelectorAll(`${el} .chg:has(.cl), ${el}:has(.fl)`),
      ].every((x) => x.querySelector('.src [style*="--syn"]')),
    el
  );
  await page.evaluate(
    (el) =>
      new Promise<void>((done) => {
        let t = setTimeout(done, 500);
        const late = new MutationObserver(() => {
          clearTimeout(t);
          t = setTimeout(done, 500);
        });
        late.observe(document.querySelector(el)!, {
          childList: true,
          subtree: true,
        });
      }),
    el
  );
}
