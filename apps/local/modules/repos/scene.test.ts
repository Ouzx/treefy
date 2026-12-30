import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";

import { review, targetOf } from "@treefy/core";
import {
  commit,
  git,
  repo,
  scratch,
  t,
  write,
} from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { project } from "../../shared/data";
import { io } from "../../shared/io";
import { lanesHere } from "../prs/lanes";
import {
  holding,
  lanesStamp,
  placesStamp,
  projectStamp,
  reviewStamp,
  sceneOf,
} from "./scene";

const doc = (title: string, ...nodes: string[]) =>
  t(`# ${title}`, "", "```text", title, ...nodes, "```", "");

/**
 * A workspace whose docs link into its submodule's and into a linked repo's; wt/a in both of its repos, wt/b in the top alone, each
 * with a worktree, wt/o in the submodule alone, rewording its doc; and a commit on main.
 */
const workspace = () => {
  const lib = repo({
    "src/l.ts": "export const l = 1;\n",
    "docs/index.md": doc("Lib", "└── l → src/l.ts#l"),
  });
  const beside = repo({ "docs/far.md": doc("Far", "└── far") });
  const top = repo({
    ".gitignore": "worktrees/\n",
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": "export const b = 1;\n",
    "docs/index.md": doc(
      "Top",
      "├── a → src/a.ts#a",
      "├── the job → [[docs/job]]",
      "├── lib → [[lib/docs/index]]",
      "└── far → [[beside/docs/far]]"
    ),
    "docs/job.md": doc("Job", "└── b → src/b.ts#b"),
  });
  git(top, "submodule", "add", "-q", lib, "lib");
  commit(top, {}, "add lib");
  const wt = (dir: string, branch: string, name: string) => {
    const at = join(top, "worktrees", name);
    git(dir, "worktree", "add", "-q", "-b", branch, at);
    return at;
  };
  const a = wt(top, "wt/a", "a");
  const b = wt(top, "wt/b", "b");
  const l = wt(join(top, "lib"), "wt/a", "lib-a");
  commit(a, { "src/a.ts": "export const a = 2;\n" }, "a");
  commit(b, { "src/b.ts": "export const b = 2;\n" }, "b");
  commit(l, { "src/l.ts": "export const l = 2;\n" }, "l");
  const o = wt(join(top, "lib"), "wt/o", "lib-o");
  commit(o, { "docs/index.md": doc("Lib", "└── l, new → src/l.ts#l") }, "o");
  return { top, lib: join(top, "lib"), beside, a, b, l };
};

describe("sceneOf: what a workspace's reviews stand on, and the stamps of it", () => {
  test("whenever a review, the project or the lanes come out another, so does its stamp; and a change elsewhere leaves a review's stamp as it was", async () => {
    const w = workspace();
    const linked = { beside: w.beside };
    const head = git(w.top, "rev-parse", "HEAD").trim();
    const inside = git(w.lib, "rev-parse", "wt/o").trim();
    const ids = [
      "branch:wt/a",
      "branch:wt/b",
      `commit:${head}`,
      `commit:${inside}`,
      `worktree:${w.a}`,
      `worktree:${w.top}`,
      `worktree:${w.l}`,
    ];
    const read = async () => {
      const scene = await sceneOf(io, w.top, linked);
      const said = async (x: Promise<unknown>) => JSON.stringify(await x);
      return new Map(
        await Promise.all([
          ...ids.map(async (id) => {
            const target = await targetOf(io, w.top, id);
            const x = await said(review(io, w.top, target, linked));
            return [id, { said: x, stamp: reviewStamp(scene, id) }] as const;
          }),
          said(project(io, w.top)).then(
            (x) => ["project", { said: x, stamp: projectStamp(scene) }] as const
          ),
          said(lanesHere(io, w.top)).then(
            (x) => ["lanes", { said: x, stamp: lanesStamp(scene) }] as const
          ),
        ])
      );
    };
    let was = await read();
    /** After a change: which of them came out another, and which only have another stamp. */
    const after = async (change: () => unknown) => {
      change();
      const now = await read();
      const other = [...now].filter(([id, x]) => x.said !== was.get(id)!.said);
      const stamped = [...now].filter(
        ([id, x]) => x.stamp === undefined || x.stamp !== was.get(id)!.stamp
      );
      was = now;
      const names = (l: typeof other) => l.map(([id]) => id);
      // None changed under a stamp that stayed
      expect(names(stamped)).toEqual(expect.arrayContaining(names(other)));
      return { changed: names(other), stamped: names(stamped) };
    };
    const A = `worktree:${w.a}`;
    // An agent's file saved: its worktree's review and the project, and no other review looked at again
    expect(
      (await after(() => write(w.a, { "src/a.ts": "export const a = 3;\n" })))
        .stamped
    ).toEqual([A, "project"]);
    // Saved again, the project has nothing new to say of it
    expect(
      (await after(() => write(w.a, { "src/a.ts": "export const a = 4;\n" })))
        .stamped
    ).toEqual([A]);
    expect((await after(() => {})).stamped).toEqual([]);
    // A tree doc changed there too: what may overlap it
    await after(() =>
      write(w.a, { "docs/job.md": doc("Job", "└── b, twice → src/b.ts#b") })
    );
    const overlap = await after(() =>
      commit(
        w.b,
        { "docs/job.md": doc("Job", "└── b, thrice → src/b.ts#b") },
        "its doc"
      )
    );
    expect(overlap.changed).toContain("branch:wt/b");
    expect(was.get("branch:wt/b")!.said).toContain("also changed in");
    expect(
      (await after(() => git(w.a, "checkout", "-q", "docs"))).changed
    ).toContain("branch:wt/b");
    // A commit on a branch, in the top and in the submodule
    expect(
      (await after(() => commit(w.a, { "src/new.ts": "n\n" }, "more"))).changed
    ).toContain("branch:wt/a");
    const inLib = await after(() => commit(w.l, { "src/m.ts": "m\n" }, "m"));
    expect(inLib.changed).toContain("branch:wt/a");
    expect(inLib.stamped).not.toContain("branch:wt/b");
    // A file moved by hand is one gone and one new, until git's index says it's the same
    await after(() =>
      renameSync(join(w.a, "src/new.ts"), join(w.a, "src/newer.ts"))
    );
    expect((await after(() => git(w.a, "add", "-A"))).changed).toContain(A);
    // The submodule's doc its commit wrote, written in another worktree of it too
    expect(
      (
        await after(() =>
          write(w.l, { "docs/index.md": doc("Lib", "└── l, twice") })
        )
      ).changed
    ).toContain(`commit:${inside}`);
    // How the checkout has git read files, uncommitted, hides no line of a branch's
    expect(
      (await after(() => write(w.top, { ".gitattributes": "*.ts -diff\n" })))
        .changed
    ).not.toContain("branch:wt/a");
    await after(() => rmSync(join(w.top, ".gitattributes")));
    // Main moves on, here, and as a fetch brings it; origin says which branch is its default
    await after(() =>
      commit(
        w.top,
        { "docs/job.md": doc("Job", "└── b, as main has it → src/b.ts#b") },
        "main"
      )
    );
    await after(() =>
      git(w.top, "update-ref", "refs/remotes/origin/main", "wt/a")
    );
    await after(() => {
      git(w.top, "update-ref", "refs/remotes/origin/trunk", "wt/b~1");
      git(
        w.top,
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        "refs/remotes/origin/trunk"
      );
    });
    // The docs of a repo a review leaves out, and of the linked one, as their folders hold them
    expect(
      (await after(() => rmSync(join(w.lib, "docs/index.md")))).changed
    ).toContain("project");
    await after(() => git(w.lib, "checkout", "-q", "docs"));
    expect(
      (
        await after(() =>
          write(w.beside, { "docs/far.md": "no tree any more\n" })
        )
      ).stamped
    ).toContain("branch:wt/b");
    // New and gone: a file, a folder's worth, a rename, what git ignores, a branch, a worktree
    await after(() => write(w.a, { "src/x/y.ts": "y\n", "src/z.ts": "z\n" }));
    await after(() => git(w.a, "mv", "src/b.ts", "src/c.ts"));
    await after(() => rmSync(join(w.a, "src/z.ts")));
    await after(() =>
      write(w.a, { ".gitattributes": "*.ts linguist-generated\n" })
    );
    // How the repo has git make a diff
    expect(
      (await after(() => git(w.top, "config", "diff.algorithm", "histogram")))
        .stamped
    ).toContain("branch:wt/a");
    await after(() => git(w.top, "branch", "wt/c", "wt/a"));
    await after(() => git(w.top, "worktree", "remove", w.b));
    await after(() =>
      git(w.top, "worktree", "add", "-q", `${scratch()}/b`, "wt/b")
    );
    await after(() => git(w.lib, "branch", "wt/b", "wt/a"));
    await after(() => git(w.lib, "checkout", "-q", "--detach", "wt/a"));
  }, 120_000);

  test("a shallow clone made whole has another stamp, though no branch moved: more history is there to read", async () => {
    const up = repo({ "a.ts": "a\n" });
    commit(up, { "a.ts": "b\n" }, "two");
    const dir = join(scratch(), "clone");
    git(up, "clone", "-q", "--depth", "1", `file://${up}`, dir);
    const stamps = async () => {
      const s = await sceneOf(io, dir, {});
      return [projectStamp(s), lanesStamp(s), placesStamp(s)];
    };
    const before = await stamps();
    expect(await stamps()).toEqual(before);
    git(dir, "fetch", "-q", "--unshallow", "origin");
    const now = await stamps();
    expect(now.filter((x, i) => x === before[i])).toEqual([]);
  });

  test("an entry it can't tell has no stamp: a word that may name another commit tomorrow, a worktree that isn't there, one that moved a submodule", async () => {
    const w = workspace();
    git(w.lib, "checkout", "-q", "--detach", "wt/a");
    const scene = await sceneOf(io, w.top, {});
    expect([
      reviewStamp(scene, "commit:HEAD"),
      reviewStamp(scene, "worktree:/nowhere"),
      reviewStamp(scene, `worktree:${w.top}`),
    ]).toEqual([undefined, undefined, undefined]);
    expect(reviewStamp(scene, `worktree:${w.a}`)).toBeTruthy();
    expect([holding(scene, "wt/a"), holding(scene, "wt/b")]).toEqual([
      ["", "lib"],
      [""],
    ]);
    // The branch its PR merges into is part of it
    expect(reviewStamp(scene, "branch:wt/a", { "": "wt/b" })).not.toBe(
      reviewStamp(scene, "branch:wt/a")
    );
  });
});
