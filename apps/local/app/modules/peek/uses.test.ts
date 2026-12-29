import { describe, expect, test } from "vitest";

import { usesOf } from "./uses";
import type { Found } from "./uses";

const at = (path: string, line: number, text: string): Found => ({
  path,
  lines: [line, line],
  text,
});
const hits = [
  at("docs/tea.md", 4, "It runs in `steep` for as long as the tea says."),
  at("src/brew.ts", 1, 'import { steep } from "./timer";'),
  at("src/brew.ts", 9, "  steep(tea.time, done);"),
  at("src/index.ts", 3, "  steep,"),
  at("src/pot.ts", 7, "  const cup = await steep(3);"),
  at("src/timer.ts", 2, "/** steep: counts a cup's time down. */"),
  at("src/timer.ts", 3, "export function steep(time: number) {"),
  at("src/timer.ts", 8, "    return steep(time - 1);"),
];
const defs: Found[] = [
  { path: "src/timer.ts", lines: [2, 10], text: "/** steep */" },
];
const say = (list: Found[]) => list.map((x) => `${x.path}:${x.lines[0]}`);

describe("a name's uses in a peek", () => {
  test("what calls it first, then what brings it in, then the comments and docs; what defines it left out", () => {
    expect(say(usesOf(hits, defs, "steep"))).toEqual([
      "src/brew.ts:9",
      "src/pot.ts:7",
      "src/timer.ts:8",
      "src/brew.ts:1",
      "src/index.ts:3",
      "docs/tea.md:4",
      "src/timer.ts:2",
    ]);
  });

  test("asked from the line that defines it, that line is out though no definition is known: a method's", () => {
    const from = { path: "src/timer.ts", line: 3 };
    expect(say(usesOf(hits, [], "steep", from))).not.toContain(
      "src/timer.ts:3"
    );
  });
});
