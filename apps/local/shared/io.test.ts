import { posix, win32 } from "node:path";

import { review } from "@treefy/core";
import type { Io } from "@treefy/core";
import { branch, git, repo, t } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { fromRoot, io, isIn } from "./io";

test("a path is in a folder by either system's paths, and is said with git's slashes", () => {
  for (const [on, root, inner, away] of [
    [posix, "/r/shop", "/r/shop/apps/pay", "/r/shop-2/a"],
    [win32, String.raw`C:\r\shop`, String.raw`C:\r\shop\apps\pay`, "D:/a"],
    // As git says one on Windows
    [win32, "C:/r/shop", String.raw`C:\r\shop\apps\pay`, "C:/r/shop-2/a"],
  ] as const) {
    expect(fromRoot(root, inner, on)).toBe("apps/pay");
    expect([root, inner, away].map((p) => isIn(root, p, on))).toEqual([
      true,
      true,
      false,
    ]);
  }
  expect(isIn("/r/shop", "/r/shop/..a/b", posix)).toBe(true);
});

describe("texts: files as commits hold them, read by one git", () => {
  test("each as git show gives it, in the names' order; none for one that isn't there, nor for a folder", async () => {
    const files = {
      "a.md": "one\n",
      "no newline.txt": "é, 🫖 and\r\nmore",
      "empty.ts": "",
      "odd\nname.ts": "two lines in its name\n",
      "return.ts\r": "a return at its end\n",
      "looks/like.ts": "0123456789012345678901234567890123456789 blob 3\nx\n",
    };
    const dir = repo(files);
    const names = Object.keys(files).map((f) => `HEAD:${f}`);
    expect(
      await io.texts!(dir, [
        "HEAD:gone.ts",
        ...names,
        "HEAD:looks",
        "nope:a.md",
        "HEAD:a.md",
      ])
    ).toEqual([
      undefined,
      ...Object.values(files),
      undefined,
      undefined,
      "one\n",
    ]);
    expect(await io.texts!(dir, [])).toEqual([]);
  });

  test("git failing to run is no missing file: it rejects", async () => {
    await expect(io.texts!("/nowhere", ["HEAD:a.md"])).rejects.toThrow(
      /nowhere/
    );
  });

  test("a review of a repo with many tree docs starts as many gits as one with few", async () => {
    const made = (docs: number) => {
      const dir = repo({
        "src/job.ts": "export const job = 1;\n",
        ...Object.fromEntries(
          Array.from({ length: docs }, (_, i) => [
            `docs/flow${i}.md`,
            t(
              `# Flow ${i}`,
              "",
              "```text",
              `Flow ${i}`,
              "└── the job → src/job.ts#job",
              "```",
              ""
            ),
          ])
        ),
      });
      branch(dir, "wt/x", { "src/job.ts": "export const job = 2;\n" });
      git(dir, "commit", "-q", "--allow-empty", "-m", "main moves on");
      return dir;
    };
    const gits = async (docs: number) => {
      let n = 0;
      const spy: Io = {
        ...io,
        git: (args) => (n++, io.git(args)),
        texts: (dir, names) => (n++, io.texts!(dir, names)),
      };
      const r = await review(spy, made(docs), { kind: "branch", name: "wt/x" });
      expect(r.links).toHaveLength(docs);
      return n;
    };
    expect(await gits(30)).toBe(await gits(2));
  });
});
