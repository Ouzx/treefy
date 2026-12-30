import type { Hunk } from "@treefy/core";
import { slow } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { color, EXT, langOf, paint } from "./highlight";
import type { Tok } from "./highlight";
import { baseOf, numbered } from "./lines";
import { highlight } from "./shiki";

/** A block's chunks as the highlighter colors them, in order; none for a language with no grammar. */
const chunks = async (lang: string, code: string, first?: number) => {
  const out: Tok[][][] = [];
  await highlight(lang, code, (toks) => out.push(toks), first);
  return out;
};

/** Code longer than 300,000 characters: 12,000 lines. */
const LONG = Array.from({ length: 1000 }, (_, i) => [
  `/** Row ${i} */`,
  `export const row${i} = { id: ${i}, name: 'row-${i}' }`,
  ...Array(10).fill(`export const pad${i} = [1, 2, 3].map((n) => n * ${i})`),
])
  .flat()
  .join("\n");

describe("highlight: code colored as a block, a chunk of lines at a time, off the main thread", () => {
  test("each line is its tokens, their text the line, their color in both themes", async () => {
    const lines = (
      await chunks("typescript", "const a = 1\n/* two\nlines */")
    ).flat();
    expect(lines.map((l) => l.map((t) => t.text).join(""))).toEqual([
      "const a = 1",
      "/* two",
      "lines */",
    ]);
    expect(lines[0]![0]!.style).toMatch(/^color:var\(--syn-/);
    // A comment's second line is still a comment: the block is read whole
    expect(lines[2]![0]!.style).toBe(lines[1]![0]!.style);
  });

  // A long file draws its rows as it scrolls: each element a row holds is time, and most of a line is in the theme's own color
  test("text in the theme's own color carries no style, the code's own color drawing it; tokens of one style in a row are one", async () => {
    const [line] = (
      await chunks("typescript", "if (value > 40 && key.startsWith('x')) {}")
    ).flat();
    expect(line!.map((t) => t.text).join("")).toBe(
      "if (value > 40 && key.startsWith('x')) {}"
    );
    expect(line!.find((t) => t.text.includes("value"))!.style).toBeUndefined();
    expect(line!.find((t) => t.text === "if")!.style).toMatch(/^color:/);
    expect(
      line!.every((t, i) => i === 0 || t.style !== line![i - 1]!.style)
    ).toBe(true);
  });

  test("each language a path can name has its grammar, read the first time a file needs it", async () => {
    // Markdown reads `a = "b"` as words, in the theme's own color: a grammar read is one that colors the string where it can
    for (const lang of new Set(Object.values(EXT))) {
      const toks: Tok[] = [];
      expect(
        await highlight(lang, 'a = "b"', (c) => toks.push(...c.flat()))
      ).toBe(true);
      expect(toks.map((t) => t.text).join("")).toBe('a = "b"');
    }
    expect((await chunks("toml", 'a = "b"')).flat(2).some((t) => t.style)).toBe(
      true
    );
  });

  test("SQL files, migrations included, are colored", () => {
    expect(langOf("drizzle/0001_init.sql")).toBe("sql");
  });

  test("a file no language fits is plain text", async () => {
    expect(langOf("notes.unknown")).toBeUndefined();
    expect(await highlight("nothing", "a <b>", () => {})).toBe(false);
  });

  // About 3 s here, over 30 s on a CI runner: what it checks is that every line is colored, not how fast
  test(
    "code over 300,000 characters is colored to its end, a chunk at a time",
    { timeout: 30_000 * slow },
    async () => {
      expect(LONG.length).toBeGreaterThan(300_000);
      const got = await chunks("typescript", LONG, 240);
      expect(got.map((c) => c.length)).toEqual([
        240,
        ...Array(11).fill(1000),
        760,
      ]);
      const lines = got.flat();
      expect(lines.map((l) => l.map((t) => t.text).join(""))).toEqual(
        LONG.split("\n")
      );
      expect(lines[11_000]!.filter((t) => t.style).length).toBeGreaterThan(3);
    }
  );

  test("a block comment opened in one chunk and closed in the next is colored as a comment on both sides", async () => {
    const [one, two] = await chunks(
      "typescript",
      "const a = 1\n/* a comment\nover two chunks */ const b = 2",
      2
    );
    const comment = one![1]![0]!.style;
    expect(two![0]![0]).toEqual({ text: "over two chunks */", style: comment });
    expect(two![0]!.find((t) => t.text === "const")!.style).not.toBe(comment);
  });

  test("a line of 2,000 characters or more is left plain, so it holds up no chunk", async () => {
    const line = `const x = [${Array(400).fill("'abc'").join(", ")}]`;
    expect(
      (await chunks("typescript", `${line}\nconst y = 1`))
        .flat()
        .map((l) => l.filter((t) => t.style).length > 0)
    ).toEqual([false, true]);
  });

  test("the worker answers a block a chunk at a time, then says it's done; one it can't color with no chunk", async () => {
    // Its module in a worker's scope, as the page starts it: what it posts, and the handler it sets
    const got: unknown[] = [];
    const scope = globalThis as unknown as {
      onmessage: ((e: { data: unknown }) => Promise<void>) | null;
      postMessage: (m: unknown) => void;
    };
    Object.assign(scope, {
      onmessage: null,
      postMessage: (m: unknown) => got.push(m),
    });
    await import("../worker");
    const ask = async (data: {
      id: number;
      lang: string;
      code: string;
      first?: number;
    }) => {
      got.length = 0;
      await scope.onmessage!({ data });
      return [...got];
    };
    expect(
      await ask({
        id: 1,
        lang: "typescript",
        code: "const a = 1\nconst b = 2",
        first: 1,
      })
    ).toEqual([
      { id: 1, toks: (await chunks("typescript", "const a = 1"))[0] },
      { id: 1, toks: (await chunks("typescript", "const b = 2"))[0] },
      { id: 1, done: true },
    ]);
    expect(await ask({ id: 2, lang: "nothing", code: "a" })).toEqual([
      { id: 2, done: true },
    ]);
  });
});

describe("color: what a view shows of a block while it colors", () => {
  // Two chunks: the first ten lines, then the rest
  const SHORT = LONG.split("\n").slice(0, 999).join("\n");
  const colored = (line: Tok[]) => line.some((t) => t.style);

  // A long file's card asks for each side from every change and every stretch between them: one copy, however many ask (round 15)
  test("a block comes whole from its first chunk, its lines colored so far and the rest plain, those colored kept, to the end; every view of it given the same lines", async () => {
    const shown: Tok[][][] = [];
    const also: Tok[][][] = [];
    await new Promise<void>((done) => {
      color(
        "a.ts",
        SHORT,
        (toks) => (shown.push(toks), colored(toks.at(-1)!) && done()),
        10
      );
      // A second view of it, asked while it colors
      color("a.ts", SHORT, (toks) => also.push(toks));
    });
    expect(shown.map((s) => s.length)).toEqual([999, 999]);
    expect(shown[0]!.findIndex((line) => !colored(line))).toBe(10);
    expect(shown[0]!.slice(10)).toEqual(
      SHORT.split("\n")
        .slice(10)
        .map((text) => [{ text }])
    );
    expect(
      shown[0]!.slice(0, 10).every((line, j) => shown[1]![j] === line)
    ).toBe(true);
    // The head's colors survive the whole block: every line has some, to the last
    expect(
      shown[1]!.every(
        (line, j) => colored(line) || !SHORT.split("\n")[j]!.trim()
      )
    ).toBe(true);
    // The second view, the same lines each time: no copy of its own
    expect(also).toHaveLength(2);
    expect(also.every((lines, k) => lines === shown[k])).toBe(true);
    // Asked again, it is whole at once
    let again: Tok[][] | undefined;
    color("a.ts", SHORT, (toks) => (again = toks))();
    expect(again).toBe(shown[1]);
  });

  // A view draws only the lines near its view, so a long block takes its colors a chunk at a time too, what shows first
  test(
    "a long block comes a chunk at a time too, to each view showing it, the ones before kept",
    { timeout: 30_000 * slow },
    async () => {
      const shown: Tok[][][] = [];
      const also: Tok[][][] = [];
      await new Promise<void>((done) => {
        color(
          "b.ts",
          LONG,
          (toks) => (shown.push(toks), colored(toks.at(-1)!) && done()),
          10
        );
        // A second view of it, asked while it colors
        color("b.ts", LONG, (toks) => also.push(toks));
      });
      expect(shown[0]!.findIndex((line) => !colored(line))).toBe(10);
      expect(shown.length).toBeGreaterThan(2);
      expect(shown.at(-1)![11_000]!.some((t) => t.style)).toBe(true);
      expect(
        shown[0]!.slice(0, 10).every((line, j) => shown.at(-1)![j] === line)
      ).toBe(true);
      expect(also.at(-1)).toBe(shown.at(-1));
      // Asked again, it is whole at once
      let again: Tok[][] | undefined;
      color("b.ts", LONG, (toks) => (again = toks))();
      expect(again).toBe(shown.at(-1));
    }
  );
});

describe("a hunk's colors come from its whole file (ADR-123)", () => {
  // A method of a class, two of its lines changed: its hunk starts under the class's own line, which it leaves out
  const BASE = [
    "export class Kettle {",
    "  private heat = 0;",
    "",
    "  protected async boil(tea: Tea): Promise<void> {",
    "    const target = await this.sensor.read(tea.heat);",
    "    this.heat = target;",
    "    await this.wait({ until: target, step: 1 });",
    "  }",
    "}",
  ];
  const HEAD = BASE.with(
    4,
    '    const target = await this.sensor.read({ unit: "C", at: tea.heat });'
  ).with(5, "    this.heat = Math.min(target, 100);");
  const HUNK: Hunk = {
    old: 2,
    oldLines: 8,
    new: 2,
    newLines: 8,
    context: "export class Kettle {",
    lines: [
      ...BASE.slice(1, 4).map((l) => ` ${l}`),
      ...BASE.slice(4, 6).map((l) => `-${l}`),
      ...HEAD.slice(4, 6).map((l) => `+${l}`),
      ...BASE.slice(6).map((l) => ` ${l}`),
    ],
  };
  const whole = async (lines: readonly string[]) =>
    (await chunks("typescript", lines.join("\n"))).flat();
  /** The tokens of some words of a line, in order: none for a word colored as part of a longer run. */
  const of = (line: Tok[], ...words: string[]) =>
    words.map((w) => line.find((t) => t.text.trim() === w));

  test("each side colored whole, the base rebuilt from the head and the hunk, a line picked by its number: as the whole file reads it", async () => {
    const base = baseOf(HEAD, [HUNK])!;
    expect(base).toEqual(BASE);
    const [before, after] = [await whole(base), await whole(HEAD)];
    const rows = numbered(HUNK.lines, HUNK.old, HUNK.new);
    const card = HUNK.lines.map((l, i) =>
      l[0] === "-" ? before[rows[i]!.old! - 1]! : after[rows[i]!.new! - 1]!
    );
    expect(card.map((l) => l.map((t) => t.text).join(""))).toEqual(
      HUNK.lines.map((l) => l.slice(1))
    );
    // The method's words read as a method's, each a token of its own: its modifiers, and in its body const, await and this, each
    // as the whole file has them
    expect(of(after[3]!, "protected", "async").every(Boolean)).toBe(true);
    expect(of(card[2]!, "protected", "async")).toEqual(
      of(after[3]!, "protected", "async")
    );
    for (const line of [card[3]!, card[5]!]) {
      expect(of(line, "const", "await")).toEqual(
        of(after[4]!, "const", "await")
      );
    }
    expect(of(card[7]!, "await")).toEqual(of(after[4]!, "await"));
    expect(of(card[6]!, "this")).toEqual(of(after[5]!, "this"));
  });

  test("colored alone, as a card colored a hunk before, the same lines read wrong: no class around them", async () => {
    const alone = await whole(
      HUNK.lines.filter((l) => l[0] !== "-").map((l) => l.slice(1))
    );
    const all = await whole(HEAD);
    expect(alone).not.toEqual(all.slice(1, 9));
  });
});

describe("paint: a line of tokens as HTML, its changed words marked", () => {
  test("a mark inside a token cuts it", () => {
    expect(paint([{ text: "const a = 1", style: "color:x" }], [[6, 7]])).toBe(
      '<span style="color:x">const </span><span style="color:x" class="wd">a</span><span style="color:x"> = 1</span>'
    );
  });

  test("plain text is escaped, and marked without a style", () => {
    expect(paint([{ text: "a <b>" }], [[2, 5]])).toBe(
      'a <span class="wd">&lt;b&gt;</span>'
    );
  });
});

test("a sign that turns the order of code, or draws nothing, is said by its number, and stays in the text", () => {
  expect(
    paint([
      { text: "if (admin\u202E) \u2066{", style: "color:red" },
      { text: "a\u200Bb" },
    ])
  ).toBe(
    '<span style="color:red">if (admin<span class="unseen" data-is="U+202E">\u202E</span>) <span class="unseen" data-is="U+2066">\u2066</span>{</span>a<span class="unseen" data-is="U+200B">\u200B</span>b'
  );
  const unseen = (x: string) => paint([{ text: x }]).match(/data-is="[^"]+/g);
  expect(unseen("a\u3164b\u200Dc\u00ADd\uFEFFe\u{E0041}f")).toEqual(
    ["3164", "200D", "00AD", "FEFF", "E0041"].map((x) => `data-is="U+${x}`)
  );
  // Persian's own joiner stays its own, and an emoji's
  expect(unseen("می\u200Cخواهم")).toBeNull();
  expect(paint([{ text: "👩\u200D🔧" }])).toBe("👩\u200D🔧");
});

describe("color: a block held once for every view of it", () => {
  /** A block's lines as a view asking for them now is given them: the same ones while it's held. */
  const held = (code: string) => {
    let lines: Tok[][] = [];
    color("notes.unknown", code, (l) => (lines = l))();
    return lines;
  };

  test("a long file edited over and over leaves its few newest texts held, not hundreds; the ones asked for last stay", () => {
    const [seen, left] = ["read all along", "read once"].map((t) => held(t));
    const long = (n: number) => `${"x".repeat(1_000_000)}${n}`;
    const first = held(long(0));
    for (let n = 1; n <= 5; n++) {
      const now = held(long(n));
      expect(held(long(n))).toBe(now);
      expect(held("read all along")).toBe(seen);
    }
    expect(held(long(0))).not.toBe(first);
    expect(held("read once")).not.toBe(left);
    // One longer than all that is held while it's the last
    const all = held("y".repeat(5_000_000));
    expect(held("y".repeat(5_000_000))).toBe(all);
  });
});
