import type { FileChange, Hunk } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { baseOf } from "../../shared/lines";
import { units } from "../../shared/marks";
import type { Marked } from "../../types";

// The store, which the marks are read from, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { fileSince, movedIn, movedOn, remember } = await import("./since");

/** A file of forty lines and what a change makes of it: `[line, the lines there now]`, each a hunk with two lines around it. */
const LINES = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
function changed(edits: [number, string[]][], path = "src/a.ts") {
  let shift = 0;
  const hunks = edits.map(([at, now]): Hunk => {
    const lines = [
      ...LINES.slice(at - 3, at - 1).map((l) => ` ${l}`),
      `-${LINES[at - 1]}`,
      ...now.map((l) => `+${l}`),
      ...LINES.slice(at, at + 2).map((l) => ` ${l}`),
    ];
    const h = {
      old: at - 2,
      oldLines: 5,
      new: at - 2 + shift,
      newLines: 4 + now.length,
      context: "",
      lines,
    };
    shift += now.length - 1;
    return h;
  });
  const f: FileChange = { path, status: "modified", hunks };
  const text = LINES.flatMap(
    (l, i) => edits.find(([at]) => at === i + 1)?.[1] ?? [l]
  );
  return { f, text };
}
const of = (files: FileChange[]) =>
  units(
    {
      target: { kind: "branch", name: "x" },
      repos: [],
      docs: [],
      files,
      links: [],
      flags: [],
    },
    []
  );
/** Your check of everything in a file as it was then: its marks, and what they remember. */
function checked(files: FileChange[], rev = "r1", whole = false) {
  const u = of(files);
  const what = remember(u, new Set(whole ? u.all : []));
  const marked = Object.fromEntries(
    u.all.map((k): [string, Marked] => [
      k,
      { rev, at: "2026-12-01T10:00:00Z", ...what(k) },
    ])
  );
  return { had: new Set(u.all), marked };
}

describe("movedIn and movedOn: what you checked and has moved since", () => {
  const was = changed([
    [5, ["five"]],
    [20, ["twenty"]],
  ]);
  const { had, marked } = checked([was.f]);

  test("a hunk whose lines moved, by its mark now, as it was then; one as you left it is not", () => {
    const u = of([
      changed([
        [5, ["five"]],
        [20, ["twenty", "and one"]],
      ]).f,
    ]);
    const moved = movedIn(u, had, marked);
    expect([...moved.values()].map((m) => m.lines)).toEqual([
      was.f.hunks[1]!.lines,
    ]);
    expect(movedOn(u, had, marked, moved, "r2")).toBe(true);
  });

  test("what you checked speaks for one hunk alone: its lines pasted elsewhere are new to you", () => {
    const twice = changed([
      [5, ["five"]],
      [20, ["twenty", "and one"]],
      [33, ["thirty"]],
    ]).f;
    // The lines you checked at 20, again at 33
    twice.hunks[2] = {
      ...twice.hunks[2]!,
      lines: was.f.hunks[1]!.lines.map((l) =>
        l === "+twenty" ? "+twenty, twice" : l
      ),
    };
    expect(movedIn(of([twice]), had, marked).size).toBe(1);
  });

  test("nothing moved: no switch, whatever you haven't checked", () => {
    const other = changed([[9, ["nine"]]], "src/b.ts").f;
    const u = of([was.f, other]);
    const moved = movedIn(u, had, marked);
    expect(moved.size).toBe(0);
    expect(movedOn(u, had, marked, moved, "r1")).toBe(false);
    // Another file the agent changed since is nothing you checked
    expect(movedOn(u, had, marked, moved, "r2")).toBe(false);
  });

  const none = new Map<string, Marked>();
  const more = of([
    changed([
      [5, ["five"]],
      [20, ["twenty"]],
      [33, ["new"]],
    ]).f,
  ]);

  test("a file you had read whole holds more, or what you checked in it is gone", () => {
    const whole = checked([was.f], "r1", true);
    expect(movedOn(more, whole.had, whole.marked, none, "r2")).toBe(true);
    const other = of([changed([[33, ["new"]]]).f]);
    expect(movedOn(other, had, marked, none, "r2")).toBe(true);
    // Unchecked by hand, one is yours to read again: nothing moved
    const [one] = had;
    const { [one!]: _, ...rest } = whole.marked;
    expect(
      movedOn(of([was.f]), new Set([...had].slice(1)), rest, none, "r2")
    ).toBe(false);
  });

  test("a file you had half read, whatever lands meanwhile, is nothing that moved: not at that revision, nor at a later one", () => {
    expect(movedOn(more, had, marked, none, "r1")).toBe(false);
    expect(movedOn(more, had, marked, none, "r2")).toBe(false);
    // What was gone as you last checked the file, you know of
    const [gone, ...kept] = Object.entries(marked);
    const after = {
      [gone![0].replace(/:[^:]+$/, ":gone")]: gone![1],
      ...Object.fromEntries(
        kept.map(([k, m]) => [
          k,
          { ...m, rev: "r2", at: "2026-12-02T10:00:00Z" },
        ])
      ),
    };
    const two = new Set(kept.map(([k]) => k));
    expect(movedOn(more, two, after, none, "r3")).toBe(false);
  });

  test("once you've said something of the change, whatever comes after counts: a new file alone, more in one half read; till then neither", () => {
    const file = of([was.f, changed([[9, ["nine"]]], "src/b.ts").f]);
    for (const kind of ["approved", "changes"] as const) {
      const said = { kind, rev: "r1", at: "" };
      for (const u of [file, more]) {
        expect(movedOn(u, had, marked, none, "r2")).toBe(false);
        expect(movedOn(u, had, marked, none, "r2", said)).toBe(true);
        // At the revision you said it of, nothing came
        expect(movedOn(u, had, marked, none, "r1", said)).toBe(false);
      }
      // Nothing left to read, or nothing read to tell it from: nothing to turn
      expect(movedOn(of([was.f]), had, marked, none, "r2", said)).toBe(false);
      expect(movedOn(file, new Set(), {}, none, "r2", said)).toBe(false);
    }
  });

  test("a hunk you've checked again since it moved says nothing of another like it", () => {
    const like = changed([
      [5, ["five"]],
      [20, ["twenty", "and one"]],
      [33, ["thirty"]],
    ]).f;
    like.hunks[2] = {
      ...like.hunks[2]!,
      lines: was.f.hunks[1]!.lines.slice(1),
    };
    const u = of([like]);
    const [, second] = u.all;
    const again = {
      ...marked,
      [second!]: {
        rev: "r2",
        at: "2026-12-02T10:00:00Z",
        ...u.lines.get(second!),
      },
    };
    expect(movedIn(u, had, again).size).toBe(1);
    expect(movedIn(u, new Set([...had, second!]), again).size).toBe(0);
  });
});

describe("fileSince: a file as a diff from what it was when you checked it", () => {
  const before = changed([
    [5, ["five"]],
    [12, ["twelve"]],
    [20, ["twenty", "21", "22", "23", "24", "25", "26", "27", "28"]],
  ]);
  const { had, marked } = checked([before.f]);
  const after = changed([
    [5, ["five"]],
    [12, ["twelve"]],
    [20, ["TWENTY", "21", "22", "23", "24", "25", "26", "27", "28", "29"]],
    [33, ["new", "newer"]],
  ]);
  const u = of([after.f]);
  const markOf = (i: number) => u.change.get(`src/a.ts\0${i}`);
  const news = { old: had, was: movedIn(u, had, marked) };

  test("a hunk as you left it is the file's own, one that moved is what moved in it, one you never checked is whole", () => {
    const { f, at } = fileSince(after.f, news, markOf);
    expect(at).toEqual(
      new Map([
        [2, [0, 1]],
        [3, [2]],
      ])
    );
    expect(f.hunks.map((h) => h.lines.filter((l) => l[0] !== " "))).toEqual([
      ["-twenty", "+TWENTY"],
      ["+29"],
      ["-line 33", "+new", "+newer"],
    ]);
  });

  test("its lines before are the file's as you left it, and new line numbers are the file's now", () => {
    const { f } = fileSince(after.f, news, markOf);
    // What you had read, with the file's own lines where you had read nothing
    expect(baseOf(after.text, f.hunks)).toEqual(before.text);
    for (const h of f.hunks) {
      const now = h.lines.filter((l) => l[0] !== "-").map((l) => l.slice(1));
      expect(after.text.slice(h.new - 1, h.new - 1 + h.newLines)).toEqual(now);
    }
  });

  test("one asked for is whole, though you checked it; a file all new to you is the change's own", () => {
    const { at } = fileSince(after.f, news, markOf, [0]);
    expect(at.get(0)).toEqual([0]);
    expect(at.has(1)).toBe(false);
    expect(
      fileSince(after.f, { old: new Set(), was: new Map() }, markOf).f
    ).toBe(after.f);
  });

  test("a new file you checked is one that's there; one where only what's around moved is whole, never empty", () => {
    const h: Hunk = {
      old: 0,
      oldLines: 0,
      new: 1,
      newLines: 2,
      context: "",
      lines: ["+a", "+b"],
    };
    const added: FileChange = { path: "n.ts", status: "added", hunks: [h] };
    const now = {
      ...added,
      hunks: [{ ...h, newLines: 3, lines: ["+a", "+b", "+c"] }],
    };
    const was = checked([added]);
    const u = of([now]);
    const news = { old: was.had, was: movedIn(u, was.had, was.marked) };
    const { f } = fileSince(now, news, (i) => u.change.get(`n.ts\0${i}`));
    expect(f.status).toBe("modified");
    expect(f.hunks).toEqual([
      {
        old: 1,
        oldLines: 2,
        new: 1,
        newLines: 3,
        context: "",
        lines: [" a", " b", "+c"],
      },
    ]);
    const around = changed([[5, ["five"]]]).f;
    const based = {
      ...around,
      hunks: [
        {
          ...around.hunks[0]!,
          lines: [" other", ...around.hunks[0]!.lines.slice(1)],
        },
      ],
    };
    const its = checked([around]);
    const v = of([based]);
    const moved = { old: its.had, was: movedIn(v, its.had, its.marked) };
    expect(moved.was.size).toBe(1);
    expect(
      fileSince(based, moved, (i) => v.change.get(`src/a.ts\0${i}`)).f.hunks[0]!
        .lines
    ).toEqual(based.hunks[0]!.lines);
  });
});
