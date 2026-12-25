import { expect, test } from "vitest";

import { catalog, factsOf, standing } from "../src";
import { branch, git, io, repo, t } from "./fixture";

const doc = (title: string, ...kids: string[]) =>
  t(`# ${title}`, "", "```tree", title, ...kids, "```", "");

const made = () =>
  repo({
    "src/a.ts": "export const a = 1;\n",
    "docs/index.md": doc("App", "└── Sends → [[docs/send]]"),
    "docs/send.md": `${doc("Sends", "├── send → src/a.ts#a", "└── log → src/a.ts")}\n## an old step\n\nWords.\n\n## log\n\nBy src/a.ts#a.\n`,
    "docs/alone.md": doc("Alone", "└── lost → src/gone.ts, src/a.ts#b"),
  });

test("a repo's docs in numbers, the ones the root can't reach, and the ones changed in more than one place", async () => {
  const dir = made();
  for (const name of ["wt/one", "wt/two"]) {
    branch(dir, name, { "docs/send.md": doc(name, "└── send") });
  }
  const facts = factsOf(await catalog(io, dir));
  expect(facts).toMatchObject({
    nodes: 7,
    refs: 4,
    files: 2,
    rooted: true,
    reached: 2,
  });
  expect(facts.byFile.get("src/a.ts")).toEqual(["Alone", "Sends"]);
  expect(facts.loose.map((f) => f.path)).toEqual(["docs/alone.md"]);
  expect(facts.overlaps.map((f) => [f.path, f.variants])).toEqual([
    ["docs/send.md", ["branch:wt/one", "branch:wt/two"]],
  ]);
});

test("with no root doc, nothing is out of reach", async () => {
  const dir = repo({ "docs/a.md": doc("A", "└── b") });
  expect(factsOf(await catalog(io, dir))).toMatchObject({
    rooted: false,
    reached: 0,
    loose: [],
  });
});

test("each reference and section that names nothing, in any doc, a submodule's too, whatever changed", async () => {
  const dir = made();
  git(dir, "submodule", "add", "-q", made(), "lib");
  const all = await standing(io, dir);
  // A reference in a section counts as one on a line does
  expect(all).toMatchObject({ nodes: 14, refs: 10, files: 4 });
  expect(all.docs).toHaveLength(6);
  expect(all.broken.map((f) => f.text)).toEqual([
    "docs/alone.md › lost: src/gone.ts: no such file",
    "docs/alone.md › lost: src/a.ts#b: no b in src/a.ts",
    'docs/send.md: the section "an old step" names no node',
    "lib/docs/alone.md › lost: src/gone.ts: no such file",
    "lib/docs/alone.md › lost: src/a.ts#b: no b in lib/src/a.ts",
    'lib/docs/send.md: the section "an old step" names no node',
  ]);
});
