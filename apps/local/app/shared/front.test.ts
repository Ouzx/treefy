import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "vitest";

/** What says the app is busy, and ends by itself: a spinner, a skeleton, a picture on its way. It goes on in a window you left. */
const BUSY = /\b(spin|shimmer|sx-breathe|pulse2 0\.9s)\b/;

test("every endless motion holds still in a window that isn't in front, but what says the app is busy", () => {
  const app = join(import.meta.dirname, "..");
  const still = readFileSync(join(import.meta.dirname, "away.css"), "utf-8");
  const endless = readdirSync(app, { recursive: true, encoding: "utf-8" })
    .filter((f) => f.endsWith(".css"))
    .flatMap((f) =>
      [
        ...readFileSync(join(app, f), "utf-8")
          .replaceAll(/\/\*[^]*?\*\//g, "")
          .matchAll(/([^{}]+)\{([^{}]*\binfinite\b[^{}]*)\}/g),
      ]
        .filter(([, , rule]) => !BUSY.test(/animation:[^;]*/.exec(rule!)![0]))
        .map(([, name]) => name!.trim())
    );
  expect(endless.length).toBeGreaterThan(8);
  expect(endless.filter((name) => !still.includes(`.away ${name}`))).toEqual(
    []
  );
});
