import type { FileChange } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { hk } from "./derive";
import { moves, respaced, spaceOnly } from "./moves";

const FN = [
  "export function format(cents: number) {",
  "  const whole = Math.floor(cents / 100)",
  '  const rest = String(cents % 100).padStart(2, "0")',
  "  return `${whole}.${rest}`",
  "}",
];
const file = (
  path: string,
  old: number,
  n: number,
  lines: string[]
): FileChange => ({
  path,
  status: "modified",
  hunks: [
    {
      old,
      oldLines: lines.filter((l) => l[0] !== "+").length,
      new: n,
      newLines: lines.filter((l) => l[0] !== "-").length,
      context: "",
      lines,
    },
  ],
});

describe("moves: runs of removed and added lines that match, as git --color-moved pairs them", () => {
  test("a block removed in one file and added in another: each line says where its twin block is, the first one heads it", () => {
    const from = file("src/pay.ts", 6, 6, [" }", ...FN.map((l) => `-${l}`)]);
    const to = file(
      "src/money.ts",
      0,
      1,
      FN.map((l) => `+${l}`)
    );
    const m = moves([from, to]);
    expect([...m.get(hk("src/money.ts", 0))!]).toEqual(
      FN.map((_, k) => [
        k,
        {
          dir: "+",
          file: "src/pay.ts",
          hunk: 0,
          first: 7,
          last: 11,
          head: k === 0,
        },
      ])
    );
    expect([...m.get(hk("src/pay.ts", 0))!]).toEqual(
      FN.map((_, k) => [
        k + 1,
        {
          dir: "-",
          file: "src/money.ts",
          hunk: 0,
          first: 1,
          last: 5,
          head: k === 0,
        },
      ])
    );
  });

  test("indented anew it is still moved; a line edited on the way, between lines that match, keeps its words marked", () => {
    const edited = [...FN.slice(0, 3), "  return `$${whole}.${rest}`", "}"];
    const m = moves([
      file(
        "a.ts",
        1,
        1,
        FN.map((l) => `-${l}`)
      ),
      file(
        "b.ts",
        1,
        1,
        edited.map((l, k) => `+${k === 1 ? "  " : ""}${l}`)
      ),
    ]);
    const b = m.get(hk("b.ts", 0))!;
    expect([...b.keys()]).toEqual([0, 1, 2, 3, 4]);
    expect(b.get(3)!.words).toEqual([[11, 12]]);
    expect(b.get(1)!.words).toBeUndefined();
    expect(m.get(hk("a.ts", 0))!.get(3)!.words).toEqual([]);
    // Edited on the last line its source run holds: still the block's
    const end = moves([
      file("a.ts", 1, 1, [...FN.slice(0, 4).map((l) => `-${l}`), " }"]),
      file(
        "b.ts",
        1,
        1,
        edited.map((l) => `+${l}`)
      ),
    ]);
    expect([...end.get(hk("b.ts", 0))!.keys()]).toEqual([0, 1, 2, 3]);
  });

  test("too little to be a block (under 20 letters and digits), or a line changed in place in its own hunk, is no move", () => {
    expect(
      moves([
        file("a.ts", 1, 1, ["-  }", "-}"]),
        file("b.ts", 1, 1, ["+  }", "+}"]),
      ]).size
    ).toBe(0);
    expect(
      moves([
        file("a.ts", 1, 1, [
          "-    return the + same + line",
          "+  return the + same + line",
        ]),
      ]).size
    ).toBe(0);
  });
});

describe("whitespace: changes that only move spaces", () => {
  test("a hunk whose removed and added lines are the same but for whitespace", () => {
    expect(spaceOnly(["-  a = 1", "-b", "+    a = 1", "+  b", " c"])).toBe(
      true
    );
    expect(spaceOnly(["-a = 1", "+a = 2"])).toBe(false);
    expect(spaceOnly([" a"])).toBe(false);
  });

  test("respaced: in a run of removed lines and the added ones after it, each pair the same but for whitespace, the added line by its removed one", () => {
    expect([...respaced(["-  a", "-x = 1", "+    a", "+x = 2", " c"])]).toEqual(
      [[2, 0]]
    );
  });
});
