import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "vitest";

import { asked, still, systemStill } from "./still";

const app = join(import.meta.dirname, "..");
const files = readdirSync(app, { recursive: true, encoding: "utf-8" }).map(
  (f) => f.replaceAll("\\", "/")
);
const read = (f: string) =>
  readFileSync(join(app, f), "utf-8").replaceAll(/\/\*[^]*?\*\//g, "");

test("nothing moves by the app's own switch, or as the system asks, whichever says so", () => {
  expect(still()).toBe(false);
  asked.value = true;
  expect(still()).toBe(true);
  asked.value = false;
  systemStill.value = true;
  expect(still()).toBe(true);
  systemStill.value = false;
});

test("one file alone asks the system for less motion: every other reads it there, by still() or the root's class, so the switch holds everywhere (ADR-170)", () => {
  expect(
    files.filter(
      (f) =>
        /\.(?:css|tsx?|html)$/.test(f) &&
        !f.includes(".test.") &&
        read(f).includes("prefers-reduced-motion")
    )
  ).toEqual(["shared/still.ts"]);
});

test("what gives or nudges under the pointer or a press stands still with it", () => {
  const sheet = read("shared/still.css");
  const nudges = files
    .filter((f) => f.endsWith(".css") && f !== "shared/still.css")
    .flatMap((f) =>
      [...read(f).matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, on, rule]) =>
        /:(?:hover|active)/.test(on!) &&
        // Its press and its icon's pose are each a name the sheet turns off; what comes whole into sight there isn't a nudge
        /(?:transform|translate|scale):(?!\s*(?:none|scaleY\(1\)|(?:scale\()?var\(--p))/.test(
          rule!
        ) &&
        !on!.includes(".out)")
          ? [on!.trim().replaceAll(/\s+/g, " ")]
          : []
      )
    );
  expect(nudges.length).toBeGreaterThan(10);
  // By the last class each names
  const missed = nudges.filter((on) => {
    const last = on.match(/\.[\w-]+/g)!.at(-1)!;
    return !new RegExp(`\\${last}(?![\\w-])`).test(sheet);
  });
  expect(missed).toEqual([]);
});
