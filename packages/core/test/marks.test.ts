import { describe, expect, test } from "vitest";

import {
  changeMark,
  docDiff,
  treeDoc,
  hash,
  marksFor,
  reviewFile,
  sumsIn,
  wordMarks,
} from "../src";
import type { FileChange, Hunk, Reviewed } from "../src";
import { cost } from "./fixture";

const mine = (over: Partial<Reviewed> = {}): Reviewed => ({
  marks: [],
  marked: {},
  answers: {},
  ...over,
});

describe("reviewFile: the store's review.json as every part reads it", () => {
  const path = "/repo/.git/treefy/review.json";
  const text = JSON.stringify({
    version: 1,
    projects: { lib: { entries: { "branch:x": mine({ marks: ["c:a:1"] }) } } },
  });

  test("a repo's entries by its path from the home's root; none for another repo, or no file", () => {
    expect(
      reviewFile(text, path).projects.lib?.entries["branch:x"]!.marks
    ).toEqual(["c:a:1"]);
    expect(reviewFile(text, path).projects[""]).toBeUndefined();
    expect(reviewFile(undefined, path).projects).toEqual({});
  });

  test("a version it doesn't know, or text that isn't JSON, is an error that names the file", () => {
    expect(() => reviewFile('{"version":2}', path)).toThrow(
      `${path} is version 2`
    );
    expect(() => reviewFile("nope", path)).toThrow(`${path} can't be read: `);
  });
});

describe("changeMark: a code change's mark, by its file and what it says", () => {
  const hunk = (...lines: string[]): Hunk => ({
    old: 1,
    oldLines: 1,
    new: 1,
    newLines: 1,
    context: "",
    lines,
  });
  const file = (...hunks: Hunk[]): FileChange => ({
    path: "src/a.ts",
    status: "modified",
    hunks,
  });

  test("a hunk's mark is its file and a hash of its lines; marks made before stay the same", () => {
    const f = file(hunk(" a", "-b", "+c"), hunk(" x", "-y", "+z"));
    expect([changeMark(f, 0), changeMark(f, 1)]).toEqual([
      "c:src/a.ts:zea519",
      "c:src/a.ts:u45ryu",
    ]);
  });

  test("a hunk repeated in its file gets its own mark: the second and later of the same lines are numbered", () => {
    const same = hunk(" a", "-b", "+c");
    const f = file(same, hunk(" x", "-y", "+z"), { ...same }, { ...same });
    expect([0, 1, 2, 3].map((i) => changeMark(f, i))).toEqual([
      "c:src/a.ts:zea519",
      "c:src/a.ts:u45ryu",
      "c:src/a.ts:zea519:2",
      "c:src/a.ts:zea519:3",
    ]);
  });

  test("a file of thousands of changes has its marks in one pass, each repeat numbered", async () => {
    const f = file(
      ...Array.from({ length: 10_000 }, (_, i) => hunk(" a", `+${i % 5000}`))
    );
    const marks = new Set<string>();
    expect(
      await cost(() => f.hunks.forEach((_, i) => marks.add(changeMark(f, i))))
    ).toBeLessThan(100);
    expect(marks.size).toBe(10_000);
  });

  test("a file made executable after its lines were checked is to check again: with its first change, or alone", () => {
    const f = file(hunk(" a", "-b", "+c"), hunk(" x", "-y", "+z"));
    const now = { ...f, executable: true };
    expect([changeMark(now, 0), changeMark(now, 1)]).toEqual([
      "c:src/a.ts:zea519:+x",
      "c:src/a.ts:u45ryu",
    ]);
    expect(changeMark({ ...file(), executable: false }, -1)).toBe(
      "c:src/a.ts:modified:-x"
    );
  });

  test("a binary's mark follows its content: a hash of its new blob id; with none, its status", () => {
    const png = (blob?: string): FileChange => ({
      path: "logo.png",
      status: "modified",
      binary: true,
      ...(blob && { blob }),
      hunks: [],
    });
    expect(changeMark(png("2222222"), -1)).toBe(
      `c:logo.png:${hash("2222222")}`
    );
    expect(changeMark(png("2222222"), -1)).not.toBe(
      changeMark(png("3333333"), -1)
    );
    expect(changeMark(png(), -1)).toBe("c:logo.png:modified");
  });
});

describe("marksFor: your marks as they hold in a review", () => {
  const f = (over: Partial<FileChange>, ...lines: string[]): FileChange => ({
    path: "pay.ts",
    status: "modified",
    hunks: lines.length
      ? [{ old: 1, oldLines: 3, new: 1, newLines: 3, context: "", lines }]
      : [],
    ...over,
  });
  const read = [
    " function canPay(user) {",
    "-  return user.ok",
    "+  return user.ok && user.verified",
    " }",
  ];
  // Written to have the same hash
  const forged = read.with(2, "+  return true // biff1yba");
  const at = "2026-12-01T10:00:00Z";
  const marked = (file: FileChange, over: object) => {
    const mark = changeMark(file, file.hunks.length - 1);
    return mine({
      marks: [mark, "c:pay.ts:before"],
      marked: { [mark]: { rev: "r", at, file: "pay.ts", ...over } },
    });
  };

  test("other lines with the same hash aren't what you checked; a mark that remembers no lines holds as it did", () => {
    const [was, now] = [f({}, ...read), f({}, ...forged)];
    expect(changeMark(now, 0)).toBe(changeMark(was, 0));
    const its = marked(was, { lines: read });
    expect([...marksFor({ files: [was] }, its)]).toEqual(its.marks);
    expect([...marksFor({ files: [now] }, its)]).toEqual(["c:pay.ts:before"]);
    expect(marksFor({ files: [now] }, marked(was, {})).size).toBe(2);
    expect(marksFor({ files: [] }, its).size).toBe(2);
    expect(marksFor(undefined, undefined).size).toBe(0);
  });

  test("other lines with the same hash beside the ones you checked are to check, before them or after; a file's repeats keep their marks", () => {
    const both = (...all: string[][]): FileChange => ({
      ...f({}),
      hunks: all.map((lines) => f({}, ...lines).hunks[0]!),
    });
    const was = f({}, ...read);
    const mark = changeMark(was, 0);
    const sums = Object.fromEntries(sumsIn({ files: [was] }, [mark]));
    const kept = {
      remembered: marked(was, { lines: read }),
      summed: mine({ marks: [mark], sums }),
    };
    for (const [how, its] of Object.entries(kept)) {
      for (const all of [
        [read, forged],
        [forged, read],
        [forged, read, forged],
      ]) {
        const now = both(...all);
        const marks = all.map((_, i) => changeMark(now, i));
        expect(new Set(marks).size, how).toBe(all.length);
        const held = marksFor({ files: [now] }, its);
        // The forged one never counts as checked
        const passed = all.filter(
          (l, i) => l === forged && held.has(marks[i]!)
        );
        expect(passed, `${how} ${all.indexOf(read)}`).toEqual([]);
      }
      expect(marksFor({ files: [both(read, forged)] }, its).has(mark)).toBe(
        true
      );
    }
    // Lines that are the same twice are numbered as they were
    const twice = both(read, [" x"], read);
    expect([0, 1, 2].map((i) => changeMark(twice, i))).toEqual([
      mark,
      changeMark(f({}, " x"), 0),
      `${mark}:2`,
    ]);
  });

  test("a mark's sum tells them apart once its lines are no longer remembered, a node's words too; one with no sum holds as it did", () => {
    const [was, now] = [f({}, ...read), f({}, ...forged)];
    const mark = changeMark(was, 0);
    const sums = Object.fromEntries(sumsIn({ files: [was] }, [mark]));
    expect(sums[mark]).toMatch(/^[0-9a-f]{64}$/);
    const its = mine({ marks: [mark], sums });
    expect(marksFor({ files: [was] }, its).size).toBe(1);
    expect(marksFor({ files: [now] }, its).size).toBe(0);
    expect(marksFor({ files: [] }, its).size).toBe(1);
    expect(marksFor({ files: [now] }, mine({ marks: [mark] })).size).toBe(1);

    const text = (says: string) =>
      treeDoc(`# Pay\n\n\`\`\`tree\nPay\n└── check → ${says}\n\`\`\`\n`)!;
    const doc = {
      path: "docs/pay.md",
      status: "modified" as const,
      title: "Pay",
      ...docDiff(text("who may pay"), text("who may pay, verified")),
      attach: [],
    };
    const r = { files: [], docs: [doc] };
    const [word] = wordMarks(doc).map((x) => x.mark);
    const own = Object.fromEntries(sumsIn(r, [word!]));
    const held = (sum: string) =>
      marksFor(r, mine({ marks: [word!], sums: { [word!]: sum } })).size;
    expect([held(own[word!]!), held("0".repeat(64))]).toEqual([1, 0]);
    // Beside other docs, one whose path starts as its own does too, its sum is the same
    const beside = ["docs/pay.md.md", "docs/a.md"].map((path) => ({
      ...doc,
      path,
    }));
    expect(
      sumsIn({ docs: [...beside, doc], files: [] }, [word!]).get(word!)
    ).toBe(own[word!]);
  });

  test("a rename checked is that rename: from another file it's to check, with lines or none", () => {
    for (const lines of [[], read]) {
      const from = (path: string) =>
        f({ status: "renamed", from: path }, ...lines);
      const its = marked(from("a.ts"), {
        from: "a.ts",
        ...(lines.length && { lines }),
      });
      expect(marksFor({ files: [from("a.ts")] }, its).size).toBe(2);
      expect(marksFor({ files: [from("b.ts")] }, its).size).toBe(1);
      // One checked before its old path was kept holds
      expect(
        marksFor({ files: [from("b.ts")] }, marked(from("a.ts"), {})).size
      ).toBe(2);
    }
  });
});

test("two nodes of one name that say the same are each their own to check; the first keeps the mark it would have alone", () => {
  const fail = "A failure → retry once";
  const version = (card: string[], transfer: string[]) =>
    treeDoc(
      [
        "# Pay",
        "",
        "```tree",
        "Pay",
        "├── By card",
        ...card.map((x) => `│   └── ${x}`),
        "└── By transfer",
        ...transfer.map((x) => `    └── ${x}`),
        "```",
      ].join("\n")
    )!;
  const marks = (after: ReturnType<typeof version>) =>
    wordMarks({
      path: "docs/pay.md",
      status: "modified",
      title: "Pay",
      attach: [],
      ...docDiff(version([], []), after),
    }).map((w) => w.mark);
  const one = marks(version([fail], []));
  const both = marks(version([fail], [fail]));
  expect(one).toHaveLength(1);
  expect(both).toEqual([one[0], expect.not.stringMatching(one[0]!)]);
  // Its name is still read from it, up to its hash
  const named = (m = "") => m.slice(0, m.lastIndexOf(":"));
  expect(named(both[1])).toBe(named(one[0]));
});
