import { symlinkSync } from "node:fs";
import { basename } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import {
  branchAt,
  changeAt,
  entryWord,
  folder,
  git,
  fromTop,
  inRepo,
  linkedAt,
  targetIn,
  topOf,
} from "./repo";
import { workspace } from "./workspace";

describe("what a word names", () => {
  test("a path starts with . or /, read from the folder it's said in; any other word is a name, and none is none", () => {
    expect(folder("../wt", "/repo/src")).toBe("/repo/wt");
    expect(folder("/repo/wt", "/elsewhere")).toBe("/repo/wt");
    expect(folder("wt/send", "/repo")).toBe("wt/send");
    expect(folder(undefined)).toBeUndefined();
    expect(entryWord("../wt", "/repo/src")).toBe("worktree:/repo/wt");
    expect(entryWord("wt/send")).toBe("wt/send");
  });

  test("a worktree named by its path reads as treefy run in it, its branch once that has commits; worktree:<path>, its uncommitted changes", async () => {
    const { ws, wt } = workspace();
    const lib = `${ws}/lib`;
    const send = { kind: "branch", name: "wt/send" };
    expect(topOf(`${wt}/src`)).toBe(topOf(wt));
    expect(await targetIn(lib, `../worktrees/${basename(wt)}`, lib)).toEqual(
      send
    );
    const at = await changeAt(wt);
    expect([at.root, at.target]).toEqual([topOf(ws), send]);
    expect((await changeAt(ws, `worktree:${wt}`)).target.kind).toBe("worktree");
  });
});

test("the branch checked out in a folder; none on a commit alone, nor outside a repo", async () => {
  const dir = fx.repo({ "a.ts": "a\n" });
  expect(await branchAt(dir)).toBe("main");
  fx.git(dir, "checkout", "-q", "--detach");
  expect(await branchAt(dir)).toBeUndefined();
  expect(await branchAt(fx.scratch())).toBeUndefined();
});

test("a path to write is in the repo by where it lands: a new file in a new folder is, one through a link that leaves isn't", () => {
  const dir = fx.repo({ "docs/a.md": "a\n" });
  const out = fx.scratch();
  symlinkSync(out, `${dir}/away`);
  symlinkSync(`${dir}/gone`, `${dir}/nowhere`);
  expect(inRepo(dir, `${dir}/docs/new/b.md`)).toBe(true);
  expect(inRepo(dir, `${out}/b.md`)).toBe(false);
  expect(inRepo(dir, `${dir}/away/b.md`)).toBe(false);
  expect(inRepo(dir, `${dir}/nowhere`)).toBe(false);
});

test("a path from the repo's top is as typed, or by where a link to the repo leads it; a link the repo holds keeps its own name", () => {
  const dir = fx.repo({ "docs/a.md": "a\n", "src/a.ts": "a\n" });
  symlinkSync("a.ts", `${dir}/src/same.ts`);
  const link = `${fx.scratch()}/link`;
  symlinkSync(dir, link);
  expect(fromTop(dir, `${dir}/docs/new/b.md`)).toBe("docs/new/b.md");
  expect(fromTop(dir, `${link}/docs/new/b.md`)).toBe("docs/new/b.md");
  expect(fromTop(dir, `${link}/src/same.ts`)).toBe("src/same.ts");
  expect(fromTop(dir, `${dir}/src/same.ts`)).toBe("src/same.ts");
  expect(fromTop(`${dir}/docs`, `${link}/src/a.ts`)).toBe("../src/a.ts");
});

test("a project with no repo linked has none", async () => {
  expect(await linkedAt(fx.repo({ "a.ts": "a\n" }))).toEqual({});
});

test("git answers with a signed commit's date alone, whether or not your git config has git log say who signed each", () => {
  const dir = fx.repo({ "a.ts": "a\n" });
  const at = fx.signed(dir);
  expect(git("-C", dir, "log", "-1", "--format=%ct", at)).toMatch(/^\d+\n$/);
});
