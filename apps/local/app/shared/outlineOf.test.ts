import { expect, test } from "vitest";

import { outlineOf, placesOf } from "./outlineOf";

test("a readme that starts at ## has each heading's place, though no heading is at the first level", () => {
  const readme = "## The idea\n\n### Why\n\n### How\n\n## Install\n";
  expect(placesOf(outlineOf("README.md", readme))).toEqual([
    { at: 1, of: 2 },
    { at: 1, of: 2 },
    { at: 2, of: 2 },
    { at: 2, of: 2 },
  ]);
});
