import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { t } from "@treefy/core/test/shape";
import { expect, test } from "vitest";

import { treefy, scratch, repo } from "../shared/fixture";

test("treefy files lists the changed files as a tree with lines added and removed, each linked to its first hunk", () => {
  const ten = Array.from({ length: 10 }, (_, i) => `line ${i + 1}\n`).join("");
  const dir = repo(
    { "README.md": "treefy\n", "src/job.ts": ten, "src/old.ts": "a\nb\n" },
    {
      "README.md": "treefy\nPlain-text trees.\n",
      "src/job.ts": ten
        .replace("line 3", "line three")
        .replace("line 9", "line nine"),
      "src/old.ts": null,
      "cli/treefy.ts": "one\ntwo\nthree\n",
      "docs/how it works.md": "a doc\n",
      "docs/logo.png": "\0PNG",
    }
  );
  // GitHub anchors a file's diff at diff-<sha256 of its path>, and a line at R<new line> or L<old line>
  const link = (path: string, line = "") =>
    `<a href="https://github.com/o/r/pull/1/files#diff-${createHash("sha256").update(path).digest("hex")}${line}">`;
  expect(
    treefy(["files", "main", "https://github.com/o/r/pull/1/files"], dir)
  ).toBe(
    t(
      "<pre>",
      "Changed files ... +7 −4",
      `├── ${link("README.md", "R2")}README.md</a> ... +1 −0`,
      "├── cli",
      `│   └── ${link("cli/treefy.ts", "R1")}treefy.ts</a> ... +3 −0`,
      "├── docs",
      `│   ├── ${link("docs/how it works.md", "R1")}how it works.md</a> ... +1 −0`,
      `│   └── ${link("docs/logo.png")}logo.png</a> .......... binary`,
      "└── src",
      `    ├── ${link("src/job.ts", "R3")}job.ts</a> ... +2 −2`,
      `    └── ${link("src/old.ts", "L1")}old.ts</a> ... +0 −2`,
      "</pre>",
      ""
    )
  );
});

test("a file or folder with a line break in its name is a line of the tree as any other", () => {
  const dir = repo(
    { "a.ts": "a\n" },
    { "a.ts": "b\n", "new\nline.ts": "a\n", "c\nd/e.ts": "a\n" }
  );
  expect(
    treefy(["files", "main", "https://github.com/o/r/pull/1/files"], dir)
      .replaceAll(/<\/?a[^>]*>/g, "")
      .split("\n")
      .slice(2, -2)
  ).toEqual([
    "├── a.ts .......... +1 −1",
    "├── new line.ts ... +1 −0",
    "└── c d",
    "    └── e.ts ... +1 −0",
  ]);
});

test('given a PR body, treefy files writes the tree under its "## Changed files" heading, above the closing lines', () => {
  const dir = repo({ "job.ts": "a\n" }, { "job.ts": "b\n" });
  const body = `${scratch({ "body.md": t("Summary.", "", "## Changed files", "", "Closes #12", "") })}/body.md`;
  expect(
    treefy(["files", "main", "https://github.com/o/r/pull/1/files", body], dir)
  ).toBe("");
  const link = `<a href="https://github.com/o/r/pull/1/files#diff-${createHash("sha256").update("job.ts").digest("hex")}R1">`;
  expect(readFileSync(body, "utf-8")).toBe(
    t(
      "Summary.",
      "",
      "## Changed files",
      "",
      "<details>",
      "<summary>+1 −1</summary>",
      "<pre>",
      "Changed files ... +1 −1",
      `└── ${link}job.ts</a> ... +1 −1`,
      "</pre>",
      "</details>",
      "",
      "Closes #12",
      ""
    )
  );
  writeFileSync(body, "Summary.\n");
  expect(
    treefy(["files", "main", "https://github.com/o/r/pull/1/files", body], dir)
  ).toContain(`${body} has no "## Changed files" heading`);
});

test("treefy files links a file whose name holds $& or a quote, and escapes the link", () => {
  const dir = repo({ 'x$&y".ts': "a\n" }, { 'x$&y".ts': "b\n" });
  const anchor = `diff-${createHash("sha256").update('x$&y".ts').digest("hex")}R1`;
  expect(
    treefy(
      ["files", "main", 'https://github.com/o/r/pull/1/files?w="1"&x'],
      dir
    )
  ).toContain(
    `└── <a href="https://github.com/o/r/pull/1/files?w=&quot;1&quot;&amp;x#${anchor}">x$&amp;y&quot;.ts</a> ... +1 −1`
  );
});

test("a renamed file is listed once, by its new path, linked to its hunk as GitHub anchors it", () => {
  const ten = Array.from({ length: 10 }, (_, i) => `line ${i + 1}\n`).join("");
  const dir = repo(
    { "src/old-name.ts": ten },
    {
      "src/old-name.ts": null,
      "src/new-name.ts": ten.replace("line 5", "line five"),
    }
  );
  const anchor = `diff-${createHash("sha256").update("src/new-name.ts").digest("hex")}R5`;
  expect(
    treefy(["files", "main", "https://github.com/o/r/pull/1/files"], dir)
  ).toBe(
    t(
      "<pre>",
      "Changed files ... +1 −1",
      "└── src",
      `    └── <a href="https://github.com/o/r/pull/1/files#${anchor}">new-name.ts</a> ... +1 −1`,
      "</pre>",
      ""
    )
  );
});

test("a base that starts with - is a revision, never one of git's options", () => {
  const dir = repo({ "job.ts": "a\n" }, { "job.ts": "b\n" });
  expect(
    treefy(
      [
        "files",
        `--output=${dir}/out.txt`,
        "https://github.com/o/r/pull/1/files",
      ],
      dir
    )
  ).toContain("treefy:");
  expect(existsSync(`${dir}/out.txt`)).toBe(false);
});

test("a PR body holds GitHub's 65,536 characters at most: the tree goes in with no links when they'd pass it, then as folders with their counts; one that just fits is as ever", () => {
  const names = (folder: string, n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`${folder}/part-${i}.ts`, "a\n"])
    );
  const url = "https://github.com/o/r/pull/1/files";
  const dir = repo(
    { "top.ts": "a\n" },
    { "top.ts": "b\n", ...names("src/a", 200), ...names("src/b", 100) }
  );
  const tree = treefy(["files", "main", url], dir).trimEnd();
  const head = "## Changed files";
  /** What a body of `n` characters, its closing line last, holds once the tree is in. */
  const into = (n: number) => {
    const end = `\n\n${head}\n\nCloses #12\n`;
    const text = "w".repeat(n - end.length) + end;
    const body = `${scratch({ "body.md": text })}/body.md`;
    expect(treefy(["files", "main", url, body], dir)).toBe("");
    return [
      readFileSync(body, "utf-8"),
      text.replace(
        head,
        () =>
          `${head}\n\n<details>\n<summary>+301 −1</summary>\n${tree}\n</details>`
      ),
    ] as const;
  };
  // While it fits, the 100 characters its fold may take counted: every link, byte for byte
  const [fits, whole] = into(65_536 - tree.length - 100);
  expect(fits).toBe(whole);
  expect(fits.length).toBeLessThanOrEqual(65_536);
  const [plain] = into(65_536 - tree.length - 99);
  expect(plain.length).toBeLessThan(65_536);
  expect(plain).not.toContain("<a href");
  expect(plain).toContain("\n│   ├── part-7.ts .... +1 −0\n");
  expect(plain.endsWith("</pre>\n</details>\n\nCloses #12\n")).toBe(true);
  const [folders] = into(65_000);
  expect(folders).toContain(
    t(
      head,
      "",
      "<details>",
      "<summary>+301 −1</summary>",
      "<pre>",
      "Changed files ... +301 −1",
      "├── src/a ............ 200 files, +200 −0",
      "├── src/b ............ 100 files, +100 −0",
      "└── the top folder ... 1 file, +1 −1",
      "</pre>",
      "</details>",
      "",
      "Closes #12",
      ""
    )
  );
});
