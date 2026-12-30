import { expect, test } from "vitest";

import { catalog, factsOf, standing } from "../src";
import { branch, git, io, repo, t, write } from "./fixture";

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
  // A reference in a section counts as one on a line does, but for a section no node holds
  expect(facts).toMatchObject({
    nodes: 7,
    refs: 5,
    files: 2,
    rooted: true,
    reached: 2,
  });
  expect(facts.byDoc.get("docs/send.md")).toEqual({ nodes: 3, refs: 3 });
  expect(facts.byFile.get("src/a.ts")).toEqual(["Alone", "Sends"]);
  expect(facts.loose.map((f) => f.path)).toEqual(["docs/alone.md"]);
  expect(facts.overlaps.map((f) => [f.path, f.variants])).toEqual([
    ["docs/send.md", ["branch:wt/one", "branch:wt/two"]],
  ]);
});

test("a code place named in a section alone counts, as a health check of the same docs has it, and is read again once its words change", async () => {
  const words = "By src/a.ts#a, never src/b.ts.\n\n```\nsrc/c.ts\n```\n";
  const dir = repo({
    "src/a.ts": "export const a = 1;\n",
    "docs/index.md": `${doc("App", "└── Sends")}\nIn src/a.ts.\n\n## Sends\n\n${words}\n## Gone\n\nBy src/a.ts.\n`,
  });
  const facts = async () => factsOf(await catalog(io, dir));
  const { refs, files, byFile } = await facts();
  expect([refs, files]).toEqual([3, 2]);
  expect(byFile.get("src/b.ts")).toEqual(["App"]);
  expect(await standing(io, dir)).toMatchObject({ refs, files });
  write(dir, { "docs/index.md": doc("App", "└── Sends → src/a.ts") });
  expect((await facts()).refs).toBe(1);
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
