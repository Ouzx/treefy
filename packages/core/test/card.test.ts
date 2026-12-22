import { describe, expect, test } from "vitest";

import {
  cardFor,
  cardText,
  CARD,
  commandsIn,
  deep,
  laneOf,
  provenBy,
  sizeOf,
} from "../src";
import type { Proof, Review } from "../src";
import { t } from "./fixture";

const FULL = t(
  "# Retries stop after three",
  "",
  "## What it does",
  "",
  "A failed upload is tried three times, then marked failed.",
  "It never blocks the queue.",
  "",
  "## Does it work",
  "",
  "- proven: Three tries, then failed: `pnpm test retry`",
  "- not proven: The live provider, there is no sandbox key",
  "",
  "## Needs you",
  "",
  "- Keep the old column for a week? → Keep it",
  "",
  "## Merge order",
  "",
  "- after wt/schema: its new column",
  "",
  "## Reviews",
  "",
  "- regular: 3 found, 3 fixed",
  "- security and speed: 2 found, 1 fixed: the cache is its own change",
  ""
);
const at = { entry: "branch:wt/retry", written: "2026-12-22T00:00:00.000Z" };

describe("the task card: the same questions, answered in the same place, whoever wrote it", () => {
  test("reads its parts, and prints back what it read", () => {
    const card = cardFor(FULL, at);
    expect(card).toEqual({
      ...at,
      title: "Retries stop after three",
      does: "A failed upload is tried three times, then marked failed.\nIt never blocks the queue.",
      works: [
        { proven: true, text: "Three tries, then failed: `pnpm test retry`" },
        {
          proven: false,
          text: "The live provider, there is no sandbox key",
        },
      ],
      needs: [
        {
          question: "Keep the old column for a week?",
          default: "Keep it",
        },
      ],
      order: [{ after: "wt/schema", why: "its new column" }],
      reviews: [
        { by: "regular", found: 3, fixed: 3 },
        {
          by: "security and speed",
          found: 2,
          fixed: 1,
          text: "the cache is its own change",
        },
      ],
    });
    expect(cardText(card)).toBe(FULL);
  });

  test("nothing to ask and any order are said, not left out; no reviews is no heading", () => {
    const md = t(
      "# A log line",
      "",
      "## What it does",
      "",
      "Logs a skipped batch.",
      "",
      "## Does it work",
      "",
      "- proven: The line is there: `pnpm test log`",
      "",
      "## Needs you",
      "",
      "Nothing.",
      "",
      "## Merge order",
      "",
      "Any order.",
      ""
    );
    const card = cardFor(md, at);
    expect([card.needs, card.order, card.reviews]).toEqual([[], [], []]);
    expect(cardText(card)).toBe(md);
  });

  test("a card that leaves something out is refused, every problem at once, with the format", () => {
    const md = t(
      "Some words",
      "",
      "## What it does",
      "",
      "x".repeat(301),
      "",
      "## Does it work",
      "",
      "Tests pass.",
      "",
      "## Needs you",
      "",
      "- Is this right?",
      "",
      "## Reviews",
      "",
      "- regular: looks good",
      "- security: 2 found, 1 fixed",
      ""
    );
    expect(() => cardFor(md, at)).toThrow(
      t(
        "the card is not complete:",
        '- no title: start with "# <the task in a few words>"',
        "- What it does is 301 characters: say it in 300, a line or two",
        '- Does it work: "Tests pass." is neither "- proven: …" nor "- not proven: …"',
        '- Needs you: "Is this right?" has no default: "- <question> → <what you do if they say nothing>", or "Nothing."',
        '- no "## Merge order"',
        '- Reviews: "regular: looks good" is not "<who>: <n> found, <n> fixed"',
        '- Reviews: "security: 2 found, 1 fixed" leaves 1 open: say why after a ":"',
        "",
        "The format:",
        "",
        CARD
      ).trimEnd()
    );
  });
});

describe("a line of the card is as good as the run behind it", () => {
  const run = (more: Partial<Proof> = {}): Proof => ({
    repo: "app",
    command: "pnpm test retry",
    code: 0,
    tree: "t1",
    ms: 1200,
    at: "2026-12-22T00:00:00.000Z",
    tail: "ok",
    ...more,
  });
  const now = (p: Proof) => p.tree === "t1";
  const line = { proven: true, text: "It stops: `pnpm test retry`" };

  test("ran on this code, ran on older code, failed, only said, or openly not proven", () => {
    expect(provenBy(line, [run()], now)).toEqual({ state: "ran", run: run() });
    expect(provenBy(line, [run({ tree: "t0" })], now).state).toBe("old");
    expect(provenBy(line, [run({ code: 1 })], now).state).toBe("failed");
    expect(provenBy(line, [], now)).toEqual({ state: "said" });
    expect(
      provenBy({ proven: true, text: "I tried it" }, [run()], now)
    ).toEqual({ state: "said" });
    expect(provenBy({ ...line, proven: false }, [run()], now)).toEqual({
      state: "not",
    });
  });

  test("a line's commands are the backticks it ends with, and any treefy ran: code named in its words is no command", () => {
    const ran = [run()];
    expect(commandsIn("It stops: `pnpm test retry`", [])).toEqual([
      "pnpm test retry",
    ]);
    expect(
      commandsIn("`send` skips it: `pnpm test retry`, `pnpm check`.", [])
    ).toEqual(["pnpm test retry", "pnpm check"]);
    expect(commandsIn("`send` skips an empty batch, seen by hand", [])).toEqual(
      []
    );
    expect(commandsIn("`pnpm test retry` passes on `send` too", ran)).toEqual([
      "pnpm test retry",
    ]);
    expect(
      provenBy(
        { proven: true, text: "`send` stops: `pnpm test retry`" },
        ran,
        now
      ).state
    ).toBe("ran");
    expect(
      provenBy({ proven: true, text: "`send` stops, I saw it" }, ran, now)
    ).toEqual({ state: "said" });
  });

  test("the last run counts; with several commands named, the worst of them", () => {
    expect(
      provenBy(
        line,
        [run({ code: 1 }), run({ at: "2026-12-22T01:00:00.000Z" })],
        now
      ).state
    ).toBe("ran");
    // The same command elsewhere is another run: a pass in one place says nothing of another's failure
    const later = "2026-12-22T01:00:00.000Z";
    for (const place of [{ repo: "web" }, { dir: "apps/b" }]) {
      const failed = run({ code: 1 });
      expect(
        provenBy(line, [failed, run({ ...place, at: later })], now)
      ).toEqual({ state: "failed", run: failed });
      expect(
        provenBy(
          line,
          [failed, run({ ...place, at: later }), run({ at: later })],
          now
        ).state
      ).toBe("ran");
    }
    const two = { proven: true, text: "`pnpm test retry` and `pnpm check`" };
    expect(provenBy(two, [run()], now).state).toBe("said");
    expect(
      provenBy(two, [run(), run({ command: "pnpm check", code: 2 })], now).state
    ).toBe("failed");
  });
});

describe("what a change costs its reviewer", () => {
  const file = (path: string, n: number) => ({
    path,
    status: "modified" as const,
    hunks: [
      {
        old: 1,
        oldLines: 0,
        new: 1,
        newLines: n,
        context: "",
        lines: Array.from({ length: n }, () => "+x"),
      },
    ],
  });
  const r = (files: ReturnType<typeof file>[], spare: string[] = []) =>
    ({
      files,
      docs: [],
      links: [],
      flags: [],
      needless: spare.map((f) => ({ file: f, hunks: [0], why: "tests" })),
    }) as unknown as Review;

  test("its code is the lines a person has to read: what needs no node left out", () => {
    expect(
      sizeOf(r([file("a.ts", 10), file("a.test.ts", 90)], ["a.test.ts"]))
    ).toEqual({ code: 10, files: 1, lines: 100, median: 10 });
    // Two branches of a task, each with its own say of a file: what one needn't read, the other changes too
    expect(
      sizeOf(r([file("a.ts", 90)], ["a.ts"]), r([file("a.ts", 500)]))
    ).toEqual({ code: 500, files: 1, lines: 590, median: 500 });
  });

  const none = { must: false, wrong: 0, looks: 0, card: true };
  const small = { code: 40, files: 2, lines: 40, median: 20 };

  test("lanes: deep for must-read code, a wrong call or a lot of code; quick for a small one whose card is enough, with nothing to ask", () => {
    expect(laneOf(small, none)).toBe("quick");
    expect(laneOf(small, { ...none, card: false })).toBe("look");
    expect(laneOf(small, { ...none, looks: 1 })).toBe("look");
    expect(laneOf(small, { ...none, must: true })).toBe("deep");
    expect(laneOf(small, { ...none, wrong: 1 })).toBe("deep");
    expect(laneOf({ ...small, code: 401 }, none)).toBe("deep");
    expect(deep({ ...small, code: 401 }, none)).toBe(true);
    expect(deep(small, { ...none, must: true })).toBe(true);
  });

  test("sample: one rule over many files, each changed a little, with nothing in it to look at; else a lot of code is deep", () => {
    const rollout = sizeOf(
      r(Array.from({ length: 60 }, (_, i) => file(`src/${i}.ts`, 12)))
    );
    expect(laneOf(rollout, none)).toBe("sample");
    expect(deep(rollout, none)).toBe(false);
    for (const found of [{ must: true }, { wrong: 1 }, { looks: 1 }]) {
      expect(laneOf(rollout, { ...none, ...found })).toBe("deep");
    }
    // A feature, as they come: many files changed a little beside a few that hold the work
    const feature = sizeOf(
      r([
        ...Array.from({ length: 40 }, (_, i) => file(`src/${i}.ts`, 6)),
        ...[310, 280, 450].map((n, i) => file(`src/work-${i}.ts`, n)),
      ])
    );
    expect([feature.median, feature.files, feature.code]).toEqual([
      6, 43, 1280,
    ]);
    expect(laneOf(feature, none)).toBe("deep");
    expect(deep(feature, none)).toBe(true);
    // Under twenty files, there is little to sample
    const few = { code: 190, files: 19, lines: 190, median: 10 };
    expect(laneOf(few, none)).toBe("look");
    expect(laneOf({ ...few, files: 20, code: 200 }, none)).toBe("sample");
  });
});
