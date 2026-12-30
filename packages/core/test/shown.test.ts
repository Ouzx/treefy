import { chmodSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import { unshown } from "../src";
import { commit, git, io, repo } from "./fixture";
import type { Files } from "./fixture";

const LINES = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
/** The file's lines with some set to others, by their number; an empty list takes one out. */
const text = (edits: Record<number, string[]> = {}) =>
  `${LINES.flatMap((l, i) => edits[i + 1] ?? [l]).join("\n")}\n`;

/** What a review of `child` from main misses of the same from `parent`, main's child it's stacked on: each a step on the files. */
async function missed(
  main: Files,
  parent: Files | ((dir: string) => void),
  child: Files | ((dir: string) => void)
) {
  const dir = repo(main);
  const base = git(dir, "rev-parse", "HEAD").trim();
  const step = (to: typeof parent) => {
    if (typeof to === "function") {
      to(dir);
    }
    return commit(dir, typeof to === "function" ? {} : to);
  };
  const from = step(parent);
  const head = step(child);
  return unshown(io, dir, { base, from, head });
}

describe("unshown: what a change shows from a newer commit and didn't from the older one it was read against", () => {
  const a = { "a.ts": text() };

  test("a line that came between, taken out; one that went, put back", async () => {
    const guard = { "a.ts": text({ 9: ["requireAdmin()", "line 9"] }) };
    const b = { "b.ts": "b\n" };
    expect(await missed(a, guard, { ...a, ...b })).toBe("a.ts");
    expect(await missed(guard, a, { ...guard, ...b })).toBe("a.ts");
    expect(await missed(a, b, { "b.ts": null, "c.ts": "c\n" })).toBe("b.ts");
    expect(await missed(b, { "b.ts": null }, { ...b, "c.ts": "c\n" })).toBe(
      "b.ts"
    );
  });

  test("a line changed twice is read as neither its first nor its last word alone", async () => {
    expect(
      await missed(
        a,
        { "a.ts": text({ 9: ["may(user)"] }) },
        { "a.ts": text({ 9: ["true"] }) }
      )
    ).toBe("a.ts");
  });

  test("the same line taken out elsewhere doesn't stand for it", async () => {
    const twice = { "a.ts": text({ 5: ["check()"] }) };
    expect(
      await missed(
        twice,
        { "a.ts": text({ 25: ["check()", "line 25"] }) },
        { "a.ts": text({}) }
      )
    ).toBe("a.ts");
  });

  test("a program's mode, a link and bytes that aren't text, undone", async () => {
    const mode = (to: number) => (dir: string) => {
      chmodSync(join(dir, "a.ts"), to);
      writeFileSync(join(dir, `${to}`), "x");
    };
    expect(await missed(a, mode(0o755), mode(0o644))).toBe("a.ts");
    const bytes = (n: number) => (dir: string) =>
      writeFileSync(join(dir, "a.bin"), Buffer.from([0, 1, n]));
    expect(await missed(a, bytes(1), bytes(2))).toBe("a.bin");
    const latin = (n: number) => (dir: string) =>
      writeFileSync(join(dir, "a.ts"), Buffer.from([65, n, 10]));
    expect(await missed(a, latin(0xe9), latin(0xe8))).toBe("a.ts");
    const link = (to: string) => (dir: string) => {
      git(dir, "rm", "-q", "--ignore-unmatch", "l");
      symlinkSync(to, join(dir, "l"));
    };
    expect(await missed(a, link("/etc"), link("a.ts"))).toBe("l");
  });

  test("a rename that puts back a line taken out before it", async () => {
    const without = { "a.ts": text({ 9: [] }) };
    expect(await missed(a, without, { "a.ts": null, "b.ts": text() })).toBe(
      "b.ts"
    );
  });

  test("none where each line was read: other files, other places in the same one, a file gone, renamed, made a program, bytes", async () => {
    const parent = { "a.ts": text({ 5: ["}", "", "}"] }), "p.ts": "p\n" };
    const main = { ...a, "old.ts": text(), "bye.ts": "bye\n" };
    expect(
      await missed(main, parent, (dir) => {
        git(dir, "mv", "old.ts", "new.ts");
        git(dir, "rm", "-q", "bye.ts");
        writeFileSync(
          join(dir, "a.ts"),
          text({ 5: ["}", "", "}"], 7: ["}"], 20: [], 25: ["}", "}"] })
        );
        writeFileSync(join(dir, "run"), "x");
        chmodSync(join(dir, "run"), 0o755);
        writeFileSync(join(dir, "a.bin"), Buffer.from([0, 1]));
      })
    ).toBeUndefined();
    // Renamed with what came between in it, whether that reads as a rename from both or as another file
    expect(
      await missed(a, parent, { "a.ts": null, "b.ts": parent["a.ts"] })
    ).toBeUndefined();
    const most = Object.fromEntries(
      LINES.slice(4, 24).map((_, i) => [i + 5, [`other ${i}`]])
    );
    expect(
      await missed(
        a,
        { "a.ts": text(most) },
        { "a.ts": null, "b.ts": text({ ...most, 1: ["one"] }) }
      )
    ).toBeUndefined();
  });

  test("none for a function added beside one that came between, though git ends the two at another brace", async () => {
    const fn = (name: string, body: string) =>
      `test("${name}", () => {\n${body}\n});\n\n`;
    const last = 'describe("z", () => {\n  z();\n});\n';
    const [x, y] = [fn("x", "  one();"), fn("y", "  two();")];
    const old = fn("x", "  old();\n  older();");
    expect(
      await missed(
        { "a.ts": old + last },
        { "a.ts": x + last },
        { "a.ts": x + y + last }
      )
    ).toBeUndefined();
  });

  test("fails for a commit that isn't here", async () => {
    const dir = repo(a);
    const base = git(dir, "rev-parse", "HEAD").trim();
    await expect(
      unshown(io, dir, { base, from: "f".repeat(40), head: base })
    ).rejects.toThrow();
  });
});
