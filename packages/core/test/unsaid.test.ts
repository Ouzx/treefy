import { expect, test } from "vitest";

import { review, unsaid } from "../src";
import { branch, io, repo } from "./fixture";

test("what a pre-review says nothing of: code no step names, by its file, its node or one under that; tests and docs aside", async () => {
  const doc =
    "# Jobs\n\n```tree\njobs\n├── send\n│   ├── pack it → src/pack.ts\n│   └── post it → src/post.ts\n└── log → src/log.ts\n```\n";
  const files = ["src/pack.ts", "src/post.ts", "src/log.ts", "src/lone.ts"];
  const all = (n: number) =>
    Object.fromEntries(files.map((f) => [f, `export const a = ${n};\n`]));
  const dir = repo({ "docs/index.md": doc, ...all(1) });
  branch(dir, "wt/a", {
    ...all(2),
    "docs/index.md": doc.replace("log →", "log all →"),
    "test/a.test.ts": "check()\n",
  });
  const r = await review(io, dir, { kind: "branch", name: "wt/a" });
  const left = (...at: { doc?: string; node?: string; file?: string }[]) =>
    unsaid(r, {
      steps: at.map((x) => ({ at: x, call: "✓", text: "", title: "" })),
    }).map((f) => f.path);
  expect(left()).toEqual(files.toSorted());
  expect(left({ doc: "docs/index.md", node: "send" })).toEqual([
    "src/log.ts",
    "src/lone.ts",
  ]);
  expect(
    left({ doc: "docs/index.md", node: "post it" }, { file: "src/lone.ts" })
  ).toEqual(["src/log.ts", "src/pack.ts"]);
  expect(left({ doc: "docs/index.md" }, { file: "lone.ts" })).toEqual([]);
  // A file of the same name elsewhere is another
  const two = {
    docs: [],
    links: [],
    needless: [],
    files: [
      { path: "src/a.ts" },
      { path: "app/src/a.ts" },
      { path: "e2e/a.visual.test.ts" },
    ].map((f) => ({
      ...f,
      hunks: [{}],
    })),
  } as unknown as Parameters<typeof unsaid>[0];
  expect(
    unsaid(two, {
      steps: [{ at: { file: "src/a.ts" }, call: "✓", text: "", title: "" }],
    }).map((f) => f.path)
  ).toEqual(["app/src/a.ts"]);
});
