import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";

import { describe, expect, test } from "vitest";

import {
  catalog,
  changeMark,
  checksOf,
  docsNaming,
  idOf,
  named,
  patch,
  review,
  submodules,
  targetOf,
} from "../src";
import type { Io, Target } from "../src";
import { integration } from "../src/review/repo";
import {
  branch,
  commit,
  cost,
  git,
  io,
  repo,
  scratch,
  t,
  write,
} from "./fixture";
import type { Files } from "./fixture";
import { JOB, doc, NODES, base, SEND, flags } from "./review-helpers";

/** The repo the test is on; wt reviews one of its branches. */
let dir = "";
const wt = (name: string) => review(io, dir, { kind: "branch", name });

describe("targets: a branch, a worktree, a commit", () => {
  test("a branch's base, when origin's HEAD names a branch that is gone: main", async () => {
    dir = base();
    branch(dir, "wt/send", { "src/job.ts": SEND });
    git(
      dir,
      "symbolic-ref",
      "refs/remotes/origin/HEAD",
      "refs/remotes/origin/master"
    );
    expect((await wt("wt/send")).repos[0]!.base).toBe(
      git(dir, "rev-parse", "main").trim()
    );
  });

  test("the integration branch: origin's default and its local copy, else main or master, those that are here; asked of git once when it's main", async () => {
    dir = repo({ "a.ts": "a\n" });
    const asked: string[][] = [];
    const refs = () =>
      integration(
        { ...io, git: (args) => (asked.push(args), io.git(args)) },
        dir
      );
    const origin = (name: string) =>
      git(dir, "update-ref", `refs/remotes/origin/${name}`, "main");
    const def = (name: string) =>
      git(
        dir,
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        `refs/remotes/origin/${name}`
      );
    expect(await refs()).toEqual(["refs/heads/main"]);
    git(dir, "branch", "master");
    // A branch in a folder of the name is another branch
    git(dir, "branch", "trunk/old");
    origin("main");
    expect(await refs()).toEqual([
      "refs/heads/main",
      "refs/remotes/origin/main",
      "refs/heads/master",
    ]);
    def("main");
    expect(await refs()).toEqual([
      "refs/heads/main",
      "refs/remotes/origin/main",
    ]);
    expect(asked).toHaveLength(3);
    origin("trunk");
    def("trunk");
    expect(await refs()).toEqual(["refs/remotes/origin/trunk"]);
  });

  test("with no word, the branch checked out, even where a tag has its name", async () => {
    dir = base();
    branch(dir, "v2", { "src/job.ts": SEND });
    git(dir, "tag", "v2", "main");
    git(dir, "checkout", "-q", "v2");
    expect(await targetOf(io, dir)).toEqual({ kind: "branch", name: "v2" });
  });

  test("a word is a name unless it starts with branch:, worktree: or commit:", async () => {
    dir = base();
    branch(dir, "commits", { "src/job.ts": SEND });
    git(
      dir,
      "worktree",
      "add",
      "-q",
      "-b",
      "wt/two",
      `${scratch()}/branch2`,
      "main"
    );
    expect(await targetOf(io, dir, "commits")).toEqual({
      kind: "branch",
      name: "commits",
    });
    expect((await targetOf(io, dir, "branch2")).kind).toBe("worktree");
    expect(await targetOf(io, dir, "commit:commits")).toEqual({
      kind: "commit",
      rev: "commits",
    });
  });

  test("worktree: names only a worktree of this repo or a submodule: another repo's folder, whose config would run a command as git reads it, is refused", async () => {
    dir = base();
    const ran = `${scratch()}/ran`;
    // Another repo inside this one, as a folder a change commits, and one beside it, as an agent could make
    mkdirSync(`${dir}/vendor/other`, { recursive: true });
    for (const other of [
      repo({ "a.ts": "one\n" }, `${dir}/vendor/other`),
      repo({ "a.ts": "one\n" }),
    ]) {
      git(other, "config", "core.fsmonitor", `touch ${ran}; false`);
      write(other, { "a.ts": "two\n" });
      await expect(targetOf(io, dir, `worktree:${other}`)).rejects.toThrow(
        `${other} is no worktree of this repo or its submodules`
      );
    }
    expect(existsSync(ran)).toBe(false);
    expect(await targetOf(io, dir, `worktree:${dir}/docs`)).toEqual({
      kind: "worktree",
      path: dir,
    });
  });

  test("worktree: refuses a planted worktree that names this repo's git folder as its own, whose config.worktree would run a filter; real worktrees and submodules, absorbed or not, pass", async () => {
    dir = base();
    const ran = `${scratch()}/ran`;
    // git reads a worktree's own config.worktree once the repo turns it on, as git sparse-checkout does
    git(dir, "config", "extensions.worktreeConfig", "true");
    const evil = `${dir}/Downloads/evil`;
    mkdirSync(`${evil}/wt`, { recursive: true });
    write(evil, {
      ".git": "gitdir: wt\n",
      ".gitattributes": "* filter=a\n",
      "src/job.ts": "planted\n",
      "wt/commondir": "../../../.git\n",
      "wt/HEAD": "ref: refs/heads/main\n",
      "wt/config.worktree": `[filter "a"]\n\tclean = touch ${ran}; cat\n`,
    });
    copyFileSync(`${dir}/.git/index`, `${evil}/wt/index`);
    await expect(targetOf(io, dir, `worktree:${evil}`)).rejects.toThrow(
      `${evil} is no worktree of this repo or its submodules`
    );
    expect(existsSync(ran)).toBe(false);
    // A worktree, a submodule whose git folder is absorbed, and one that keeps its own
    const tree = `${scratch()}/tree`;
    git(dir, "worktree", "add", "-q", "-b", "wt/tree", tree, "main");
    const lib = repo({ "a.ts": "one\n" });
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(lib, "clone", "-q", lib, `${dir}/own`);
    git(dir, "submodule", "add", "-q", lib, "own");
    for (const path of [tree, `${dir}/lib`, `${dir}/own`]) {
      expect(await targetOf(io, dir, `worktree:${path}`)).toEqual({
        kind: "worktree",
        path,
      });
    }
  });

  test("a branch and a tag of one name, and git set to color everything or show submodule diffs inline, read the same", async () => {
    dir = base();
    branch(dir, "v1", { "src/job.ts": SEND });
    git(dir, "tag", "v1", "main");
    git(dir, "config", "color.ui", "always");
    git(dir, "config", "diff.submodule", "diff");
    expect((await catalog(io, dir)).variants.map((v) => v.id)).toEqual([
      "branch:v1",
    ]);
    expect((await wt("v1")).links.map((l) => l.node)).toEqual(["0.1"]);
  });

  test("a branch's changes since it left main: what main got since is not the branch's", async () => {
    dir = base();
    branch(dir, "wt/send", { "src/job.ts": SEND });
    commit(dir, { "src/other.ts": "later on main\n" });
    const r = await wt("wt/send");
    expect(r.repos).toEqual([
      {
        path: "",
        base: git(dir, "rev-parse", "main~").trim(),
        head: git(dir, "rev-parse", "wt/send").trim(),
      },
    ]);
    expect(r.files.map((f) => f.path)).toEqual(["src/job.ts"]);
  });

  test("a branch's change is its PR's on GitHub: git's own diff from the merge base, renames found, hunks a line apart joined, whatever git is set to", async () => {
    const list = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
    const kept = Array.from({ length: 10 }, (_, i) => `kept ${i + 1}`);
    dir = repo({
      "src/list.ts": t(...list, ""),
      "src/old.ts": t(...kept, ""),
      "src/gone.ts": "bye\n",
      "src/end.ts": "a\nb",
      "src/win.txt": "one\r\ntwo\r\n",
      "src/swap.ts": "z\n}\n}\n",
      "src/logo.bin": "\0one",
    });
    branch(dir, "wt/pr", {
      "src/list.ts": t(
        ...list.map((l) =>
          l === "line 4" || l === "line 12" ? `${l} changed` : l
        ),
        ""
      ),
      "src/old.ts": null,
      "src/new.ts": t(...kept.map((l) => (l === "kept 5" ? "five" : l)), ""),
      "src/gone.ts": null,
      "src/end.ts": "a\nc",
      "src/win.txt": "one\r\n2\r\n",
      "src/swap.ts": "}\ny\nz\n",
      "src/logo.bin": "\0two",
    });
    commit(dir, { "src/later.ts": "main moved on\n" });
    const fork = git(dir, "merge-base", "main", "wt/pr").trim();
    const github = patch(
      git(
        dir,
        "diff",
        "-M",
        "--inter-hunk-context=1",
        "--full-index",
        fork,
        "wt/pr"
      )
    );
    for (const [key, value] of [
      ["diff.algorithm", "histogram"],
      ["diff.context", "1"],
      ["diff.indentHeuristic", "false"],
      ["diff.renames", "false"],
      ["diff.noprefix", "true"],
    ]) {
      git(dir, "config", key!, value!);
    }
    const r = await wt("wt/pr");
    expect(r.files).toEqual(github);
    expect(
      r.files.map((f) => [
        f.status,
        f.from ?? "",
        f.path,
        f.hunks.map((h) => `-${h.old},${h.oldLines} +${h.new},${h.newLines}`),
      ])
    ).toEqual([
      ["modified", "", "src/end.ts", ["-1,2 +1,2"]],
      ["deleted", "", "src/gone.ts", ["-1,1 +0,0"]],
      ["modified", "", "src/list.ts", ["-1,15 +1,15"]],
      ["modified", "", "src/logo.bin", []],
      ["renamed", "src/old.ts", "src/new.ts", ["-2,7 +2,7"]],
      ["modified", "", "src/swap.ts", ["-1,3 +1,3"]],
      ["modified", "", "src/win.txt", ["-1,2 +1,2"]],
    ]);
    const lines = (path: string) =>
      r.files.find((f) => f.path === path)!.hunks[0]!.lines;
    expect(lines("src/end.ts")).toEqual([
      " a",
      "-b",
      "\\ No newline at end of file",
      "+c",
      "\\ No newline at end of file",
    ]);
    expect(lines("src/swap.ts")).toEqual(["-z", "-}", " }", "+y", "+z"]);
    expect(lines("src/win.txt")).toEqual([" one\r", "-two\r", "+2\r"]);
  });

  test("a branch cut before main got its tree docs reads main's: its code links to their nodes", async () => {
    dir = repo({ "src/job.ts": JOB });
    branch(dir, "wt/send", { "src/job.ts": SEND });
    commit(dir, { "docs/job.md": doc(...NODES) });
    const r = await wt("wt/send");
    expect(r.links.map((l) => [l.doc, l.node, l.by])).toEqual([
      ["docs/job.md", "0.1", "symbol"],
    ]);
    expect(r.flags).toEqual([]);
  });

  test("main's docs are read only from a tip that moved past the branch's base, never a local main behind it", async () => {
    dir = repo({ "src/job.ts": JOB });
    commit(dir, { "docs/job.md": doc(...NODES) });
    git(dir, "update-ref", "refs/remotes/origin/main", "main");
    git(dir, "reset", "-q", "--hard", "main~");
    git(dir, "checkout", "-qb", "wt/send", "origin/main");
    commit(dir, { "src/job.ts": SEND });
    git(dir, "checkout", "-q", "main");
    expect((await wt("wt/send")).links.map((l) => l.node)).toEqual(["0.1"]);
  });

  test("a node main added since, naming code the branch never had, is not stale on it; one the branch broke is", async () => {
    dir = base();
    branch(dir, "wt/send", {
      "src/job.ts": SEND.replace("function pick", "function choose"),
    });
    commit(dir, {
      "docs/job.md": doc(
        NODES[0]!,
        "├── 2. send it → src/job.ts#send",
        "└── 3. retry → src/job.ts#retry"
      ),
      "src/job.ts": `${JOB}export function retry() {}\n`,
    });
    expect(flags(await wt("wt/send"), "stale")).toEqual([
      "docs/job.md › pick the batch: src/job.ts#pick: no pick in src/job.ts",
    ]);
  });

  test("a worktree's uncommitted changes, untracked files included", async () => {
    dir = base();
    write(dir, {
      "src/job.ts": JOB.replace("slots[0]", "slots[1]"),
      "src/new.ts": "export const a = 1\n",
    });
    const r = await review(io, dir, { kind: "worktree", path: dir });
    expect(r.repos).toEqual([
      { path: "", base: git(dir, "rev-parse", "HEAD").trim(), head: "" },
    ]);
    expect(
      r.files.map((f) => [f.path, f.status, f.hunks.map((h) => h.lines)])
    ).toEqual([
      [
        "src/job.ts",
        "modified",
        [
          [
            " export function pick(slots: number[]) {",
            "-  return slots[0]",
            "+  return slots[1]",
            " }",
            " ",
            " export function send(batch: string[]) {",
          ],
        ],
      ],
      ["src/new.ts", "added", [["+export const a = 1"]]],
    ]);
    expect(r.links.map((l) => [l.file, l.node])).toEqual([
      ["src/job.ts", "0.0"],
    ]);
    expect(flags(r)).toEqual(["src/new.ts: 1 hunk no node explains"]);
  });

  test("an untracked file over 1 MB isn't read, nor any past the first 300 untracked files: each says why; a binary keeps its blob id", async () => {
    dir = base();
    const files: Files = {
      "big.txt": "x\n".repeat(600_000),
      "logo.png": "\0PNG",
    };
    for (let i = 0; i < 300; i++) {
      files[`many/${String(i).padStart(3, "0")}.ts`] =
        `export const n = ${i}\n`;
    }
    write(dir, files);
    const reads: string[] = [];
    const spy: Io = {
      ...io,
      read: (root, path) => (reads.push(path), io.read(root, path)),
    };
    const r = await review(spy, dir, { kind: "worktree", path: dir });
    const got = new Map(r.files.map((f) => [f.path, f]));
    const blob = (path: string) => git(dir, "hash-object", path).trim();
    expect(got.get("big.txt")).toEqual({
      path: "big.txt",
      status: "added",
      blob: blob("big.txt"),
      hunks: [],
      unread: "over 1 MB",
    });
    expect(got.get("logo.png")).toEqual({
      path: "logo.png",
      status: "added",
      binary: true,
      blob: blob("logo.png"),
      hunks: [],
    });
    // big.txt, logo.png and many/000 to many/297 are the first 300
    expect(got.get("many/297.ts")!.hunks).toHaveLength(1);
    expect(got.get("many/298.ts")).toEqual({
      path: "many/298.ts",
      status: "added",
      blob: blob("many/298.ts"),
      size: 21,
      hunks: [],
      unread: "past the first 300 untracked files",
    });
    expect(r.files).toHaveLength(302);
    expect(
      reads.filter((p) => p === "big.txt" || p.startsWith("many/29")).toSorted()
    ).toEqual([...Array(8).keys()].map((i) => `many/29${i}.ts`));
  });

  test("an untracked file past the first 300 is a new mark once it says something else, as long as it was; one that can't be read holds up no other", async () => {
    dir = base();
    const at = (i: number) => `many/${String(i).padStart(3, "0")}.ts`;
    write(
      dir,
      Object.fromEntries([...Array(304).keys()].map((i) => [at(i), `${i % 9}`]))
    );
    symlinkSync("nowhere", `${dir}/many/302.link`);
    const marks = async () =>
      new Map(
        (await review(io, dir, { kind: "worktree", path: dir })).files.map(
          (f) => [f.path, changeMark(f, f.hunks.length ? 0 : -1)]
        )
      );
    const was = await marks();
    write(dir, { [at(301)]: "x", [at(303)]: "y" });
    const now = await marks();
    expect([...was].filter(([p, m]) => now.get(p) !== m)).toHaveLength(2);
    expect(now.get(at(300))).toBe(was.get(at(300)));
  });

  test("an untracked program is said and marked as the one it is once committed, unless git is told no file's mode counts", async () => {
    dir = base();
    write(dir, { "run.sh": "echo\n", "plain.sh": "echo\n" });
    chmodSync(`${dir}/run.sh`, 0o755);
    symlinkSync("run.sh", `${dir}/link.sh`);
    const here: Target = { kind: "worktree", path: dir };
    const programs = async (target: Target) =>
      (await review(io, dir, target)).files
        .filter((f) => f.executable)
        .map((f) => changeMark(f, 0));
    const was = await programs(here);
    expect(was).toEqual([expect.stringMatching(/^c:run\.sh:\w+:\+x$/)]);
    git(dir, "checkout", "-qb", "wt/run");
    git(dir, "add", "run.sh", "plain.sh");
    git(dir, "commit", "-qm", "run");
    expect(await programs({ kind: "branch", name: "wt/run" })).toEqual(was);
    git(dir, "reset", "-q", "HEAD~");
    git(dir, "config", "core.fileMode", "false");
    expect(await programs(here)).toEqual([]);
  });

  test("a change of a letter that isn't UTF-8 is a new mark, though both read as one sign: committed, uncommitted or not tracked yet; the rest go by their lines", async () => {
    const put = (path: string, letter: number) =>
      writeFileSync(
        `${dir}/${path}`,
        Buffer.concat([Buffer.from("fiyat "), Buffer.from([letter, 0x0a])])
      );
    const marks = async (target: Target) =>
      (await review(io, dir, target)).files.map((f) => changeMark(f, 0));
    dir = repo({ "src/price.php": "price\n", "src/job.ts": JOB });
    git(dir, "checkout", "-qb", "wt/price");
    const here: Target = { kind: "worktree", path: dir };
    const branched: Target = { kind: "branch", name: "wt/price" };
    // ş, then ı, in Windows-1254
    put("src/price.php", 0xfe);
    put("src/new.php", 0xfe);
    write(dir, { "src/job.ts": SEND });
    const was = await marks(here);
    commit(dir, {});
    const wasIn = await marks(branched);
    expect(wasIn.toSorted()).toEqual(was.toSorted());
    put("src/price.php", 0xfd);
    put("src/new.php", 0xfd);
    commit(dir, {});
    const same = (await marks(branched)).filter((m) => wasIn.includes(m));
    expect(same.map((m) => m.split(":")[1])).toEqual(["src/job.ts"]);
    put("src/price.php", 0xfe);
    const [before] = await marks(here);
    put("src/price.php", 0xf0);
    expect(await marks(here)).not.toEqual([before]);
  });

  test("an untracked file shown with no lines, past the first 300 or a link that leads nowhere, is marked by more than its path: a change to it is a new mark", async () => {
    dir = base();
    const files: Files = {};
    for (let i = 0; i < 301; i++) {
      files[`many/${String(i).padStart(3, "0")}.ts`] =
        `export const n = ${i}\n`;
    }
    write(dir, files);
    symlinkSync("/nowhere/a", `${dir}/link`);
    const marks = async () => {
      const r = await review(io, dir, { kind: "worktree", path: dir });
      return ["link", "many/299.ts"].map((p) => {
        const f = r.files.find((x) => x.path === p)!;
        return changeMark(f, f.hunks.length - 1);
      });
    };
    const before = await marks();
    expect(await marks()).toEqual(before);
    unlinkSync(`${dir}/link`);
    symlinkSync("/nowhere/b", `${dir}/link`);
    write(dir, { "many/299.ts": "export const n = 2999\n" });
    const after = await marks();
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });

  test("a link git doesn't track yet is where it leads, never what's there: past the first 300 files too, and as it is once committed", async () => {
    dir = base();
    write(dir, {
      "a.ts": "same\n",
      "b.ts": "same\n",
      ...Object.fromEntries(
        Array.from({ length: 300 }, (_, i) => [`many/${i}.ts`, "x\n"])
      ),
    });
    const links = ["a.link", "z.link"];
    const point = (to: string) => {
      for (const l of links) {
        rmSync(`${dir}/${l}`, { force: true });
        symlinkSync(to, `${dir}/${l}`);
      }
    };
    const seen = async (target: Target) => {
      const { files } = await review(io, dir, target);
      return links.map((l) => {
        const f = files.find((x) => x.path === l)!;
        return [f.hunks[0]?.lines, changeMark(f, 0)];
      });
    };
    const here: Target = { kind: "worktree", path: dir };
    point("a.ts");
    const was = await seen(here);
    expect(was[1]![0]).toEqual(["+a.ts", "\\ No newline at end of file"]);
    point("b.ts");
    const now = await seen(here);
    expect(now.map(([, m], i) => m === was[i]![1])).toEqual([false, false]);
    git(dir, "checkout", "-qb", "wt/links");
    commit(dir, {});
    expect(await seen({ kind: "branch", name: "wt/links" })).toEqual(now);
  });

  test("a file that is binary by an attribute alone has its lines, from any worktree; one that is by its bytes has none, each asked in no git of its own", async () => {
    dir = repo({
      "src/pay.ts": "export const ok = (u) => u.ok\n",
      "src/old name.ts": Array.from({ length: 9 }, (_, i) => `l${i}\n`).join(
        ""
      ),
      "logo.png": "\0PNG",
    });
    git(dir, "checkout", "-qb", "wt/pay");
    const pngs = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`img/${i}.png`, `\0${i}`])
    );
    write(dir, {
      ".gitattributes": "*.ts -diff\n*.png binary\n",
      "src/pay.ts": "export const ok = (u) => true\n",
      "logo.png": "\0PNG2",
    });
    git(dir, "mv", "src/old name.ts", "src/new.ts");
    writeFileSync(`${dir}/src/new.ts`, "l0\n", { flag: "a" });
    let asked = 0;
    const counted: Io = {
      ...io,
      git: (args) => ((asked += Number(args.includes("-M"))), io.git(args)),
    };
    const seen = async (target: Target) =>
      (await review(counted, dir, target)).files
        .filter((f) => /^(src|logo)/.test(f.path))
        .map((f) => [
          f.path,
          f.from,
          f.binary,
          f.hunks.flatMap((h) => h.lines).filter((l) => l[0] !== " "),
        ]);
    const files = [
      ["logo.png", undefined, true, []],
      ["src/new.ts", "src/old name.ts", undefined, ["+l0"]],
      [
        "src/pay.ts",
        undefined,
        undefined,
        ["-export const ok = (u) => u.ok", "+export const ok = (u) => true"],
      ],
    ];
    expect(await seen({ kind: "worktree", path: dir })).toEqual(files);
    commit(dir, pngs);
    asked = 0;
    expect(await seen({ kind: "branch", name: "wt/pay" })).toEqual(files);
    expect(asked).toBe(3);
    git(dir, "checkout", "-q", "main");
    expect(await seen({ kind: "branch", name: "wt/pay" })).toEqual(files);
  });

  test("a tree doc made executable has that to check, beside its words when they changed too", async () => {
    dir = base();
    git(dir, "checkout", "-qb", "wt/mode");
    chmodSync(`${dir}/docs/job.md`, 0o755);
    commit(dir, {});
    const seen = async () => {
      const r = await review(io, dir, { kind: "branch", name: "wt/mode" });
      return [
        checksOf(r).map((c) => c.mark.replace(/:[^:]*$/, "")),
        r.files.map((f) => [f.path, f.executable, f.hunks]),
        flags(r),
      ];
    };
    const file = ["docs/job.md", true, []];
    expect(await seen()).toEqual([["c:docs/job.md:modified"], [file], []]);
    commit(dir, { "docs/job.md": doc(NODES[0]!, `${NODES[1]}, twice`) });
    expect(await seen()).toEqual([
      [
        "c:docs/job.md:modified",
        "n:docs/job.md#send it",
        "n:docs/job.md#send it",
      ],
      [file],
      [expect.stringContaining("send it")],
    ]);
  });

  test("one commit, against its parent; the first commit against nothing", async () => {
    dir = base();
    const sha = commit(dir, {
      "src/job.ts": JOB.replace("slots[0]", "slots[1]"),
    });
    const r = await review(io, dir, { kind: "commit", rev: sha.slice(0, 7) });
    expect(r.repos).toEqual([
      { path: "", base: git(dir, "rev-parse", `${sha}~`).trim(), head: sha },
    ]);
    expect(r.links.map((l) => l.node)).toEqual(["0.0"]);
    const first = await review(io, dir, {
      kind: "commit",
      rev: git(dir, "rev-list", "--max-parents=0", "HEAD").trim(),
    });
    expect(first.docs.map((d) => [d.path, d.status])).toEqual([
      ["docs/job.md", "added"],
    ]);
    expect(first.files.map((f) => [f.path, f.status])).toEqual([
      ["src/job.ts", "added"],
    ]);
    expect(first.flags).toEqual([]);
  });

  test("a range of commits, from one (left out) to another, as one change; its id names both and reads back", async () => {
    dir = base();
    const one = commit(dir, {
      "src/job.ts": JOB.replace("slots[0]", "slots[1]"),
    });
    const two = commit(dir, { "src/other.ts": "two\n" });
    const three = commit(dir, { "src/third.ts": "three\n" });
    const range = { kind: "commit" as const, rev: three, from: one };
    expect(idOf(range)).toBe(`commit:${one}..${three}`);
    expect(await targetOf(io, dir, idOf(range))).toEqual(range);
    expect(idOf({ kind: "commit", rev: two })).toBe(`commit:${two}`);
    const r = await review(io, dir, range);
    expect(r.repos).toEqual([{ path: "", base: one, head: three }]);
    expect(r.files.map((f) => f.path)).toEqual([
      "src/other.ts",
      "src/third.ts",
    ]);
  });

  test("a range reads from where its two ends meet: a stacked branch's own commits, whatever its base got since", async () => {
    dir = base();
    git(dir, "checkout", "-qb", "pr1");
    const one = commit(dir, { "src/one.ts": "one\n" });
    git(dir, "checkout", "-qb", "pr2");
    commit(dir, { "src/two.ts": "two\n" });
    git(dir, "checkout", "-q", "pr1");
    commit(dir, { "src/fix.ts": "fix\n" });
    const r = await review(io, dir, {
      kind: "commit",
      rev: "pr2",
      from: "pr1",
    });
    expect(r.repos[0]!.base).toBe(one);
    expect(r.files.map((f) => [f.path, f.status])).toEqual([
      ["src/two.ts", "added"],
    ]);
  });

  test("named keeps a range's from: both ends by their whole hash, as the app names its entries", async () => {
    dir = base();
    const one = commit(dir, { "src/a.ts": "a\n" });
    const two = commit(dir, { "src/b.ts": "b\n" });
    expect(
      await named(io, dir, `commit:${one.slice(0, 7)}..${two.slice(0, 7)}`)
    ).toEqual({ kind: "commit", rev: two, from: one });
    expect(await named(io, dir, `commit:${two.slice(0, 7)}`)).toEqual({
      kind: "commit",
      rev: two,
    });
  });

  test("a branch's PR base, per repo: its merge base with origin's copy of that branch, else the local one, else as without", async () => {
    const lib = repo({ "lib.ts": "one\n" });
    git(lib, "checkout", "-qb", "pr1");
    commit(lib, { "lib.ts": "two\n" });
    git(lib, "checkout", "-q", "main");
    dir = base();
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "add lib");
    git(dir, "checkout", "-qb", "pr1");
    const one = commit(dir, { "src/one.ts": "one\n" });
    git(dir, "checkout", "-qb", "pr2");
    commit(dir, { "src/two.ts": "export function two() {}\n" });
    git(dir, "checkout", "-q", "main");
    // In the submodule, pr2 is stacked on origin's pr1
    const sub = `${dir}/lib`;
    git(sub, "checkout", "-qb", "pr2", "origin/pr1");
    commit(sub, { "lib/more.ts": "more\n" });
    const files = async (bases?: Record<string, string>) =>
      (
        await review(io, dir, {
          kind: "branch",
          name: "pr2",
          ...(bases && { bases }),
        })
      ).files.map((f) => f.path);
    expect(await files()).toEqual([
      "src/one.ts",
      "src/two.ts",
      "lib/lib.ts",
      "lib/lib/more.ts",
    ]);
    // The local pr1 here, origin's pr1 in the submodule
    expect(await files({ "": "pr1", lib: "pr1" })).toEqual([
      "src/two.ts",
      "lib/lib/more.ts",
    ]);
    // A base neither origin nor here has reads as without one
    expect(await files({ "": "gone" })).toEqual([
      "src/one.ts",
      "src/two.ts",
      "lib/lib.ts",
      "lib/lib/more.ts",
    ]);
    // Origin's copy before the local one
    git(dir, "branch", "dev", "main");
    git(dir, "update-ref", "refs/remotes/origin/dev", one);
    expect(await files({ "": "dev" })).toEqual([
      "src/two.ts",
      "lib/lib.ts",
      "lib/lib/more.ts",
    ]);
    // The tree docs the branch left alone are read as its base's tip holds them, as main's are without one
    git(dir, "checkout", "-q", "pr1");
    write(dir, {
      "docs/two.md": t(
        "# Two",
        "```text",
        "Two",
        "└── two → src/two.ts#two",
        "```",
        ""
      ),
    });
    git(dir, "add", "docs/two.md");
    git(dir, "commit", "-qm", "two's doc");
    git(dir, "checkout", "-q", "main");
    const r = await review(io, dir, {
      kind: "branch",
      name: "pr2",
      bases: { "": "pr1" },
    });
    expect(r.links.map((l) => [l.file, l.doc, l.node])).toEqual([
      ["src/two.ts", "docs/two.md", "0.0"],
    ]);
  });

  test("a branch only origin has, after a fetch, reviews as origin has it, nothing checked out; a branch here of its name comes first (ADR-121)", async () => {
    const from = base();
    const origin = `${scratch()}/origin.git`;
    git(from, "clone", "-q", "--bare", from, origin);
    dir = `${scratch()}/here`;
    git(from, "clone", "-q", origin, dir);
    // Pushed by someone else: this clone has origin's copy alone, once fetched
    const other = `${scratch()}/other`;
    git(from, "clone", "-q", origin, other);
    git(other, "checkout", "-qb", "wt/theirs");
    const tip = commit(other, { "src/job.ts": SEND });
    git(other, "push", "-q", "origin", "wt/theirs");
    await expect(wt("wt/theirs")).rejects.toThrow("no branch wt/theirs");
    git(dir, "fetch", "-q", "origin");
    const r = await wt("wt/theirs");
    const main = git(dir, "rev-parse", "main").trim();
    expect(r.repos).toEqual([{ path: "", base: main, head: tip }]);
    expect(r.files.map((f) => f.path)).toEqual(["src/job.ts"]);
    expect(git(dir, "branch", "--format=%(refname:short)").trim()).toBe("main");
    // A branch here of that name is the one reviewed, whatever origin's copy holds
    git(dir, "branch", "wt/theirs", "main");
    commit(dir, { "src/mine.ts": "mine\n" });
    git(dir, "branch", "-f", "wt/theirs", "HEAD");
    git(dir, "reset", "-q", "--hard", "origin/main");
    expect((await wt("wt/theirs")).files.map((f) => f.path)).toEqual([
      "src/mine.ts",
    ]);
  });

  test("a branch here in one repo, its open PR in another from origin's copy alone: that copy is reviewed beside it, and only while the PR is open (ADR-142)", async () => {
    const lib = repo({ "lib.ts": "one\n" });
    git(lib, "checkout", "-qb", "wt/x");
    const tip = commit(lib, { "lib.ts": "two\n" });
    git(lib, "checkout", "-q", "main");
    dir = base();
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "add lib");
    branch(dir, "wt/x", { "src/job.ts": SEND });
    const files = async (bases?: Record<string, string>) =>
      (
        await review(io, dir, {
          kind: "branch",
          name: "wt/x",
          ...(bases && { bases }),
        })
      ).files.map((f) => f.path);
    expect(await files()).toEqual(["src/job.ts"]);
    expect(await files({ "": "main" })).toEqual(["src/job.ts"]);
    expect(await files({ lib: "main" })).toEqual(["src/job.ts", "lib/lib.ts"]);
    expect(
      git(`${dir}/lib`, "branch", "--format=%(refname:short)").trim()
    ).toBe("main");
    // Once it's here too, the one here
    git(`${dir}/lib`, "branch", "wt/x", tip);
    expect(await files()).toEqual(["src/job.ts", "lib/lib.ts"]);
  });

  test("the submodules checked out, nested ones and a path with a space or a quote too; none whose folder git leaves empty", async () => {
    const inner = repo({ "a.ts": "export const a = 1\n" });
    const lib = repo({ "b.ts": "export const b = 1\n" });
    git(lib, "submodule", "add", "-q", inner, "deps/inner");
    git(lib, "commit", "-qm", "inner");
    dir = base();
    for (const [from, at] of [
      [lib, "lib"],
      [lib, "my lib"],
      [inner, "off"],
      [inner, 'q"#; [a]'],
    ] as const) {
      git(dir, "submodule", "add", "-q", from, at);
    }
    git(dir, "commit", "-qm", "libs");
    git(dir, "submodule", "deinit", "-q", "-f", "off");
    git(`${dir}/lib`, "submodule", "update", "-q", "--init");
    expect(await submodules(io, dir)).toEqual([
      [`${dir}/lib`, "lib/"],
      [`${dir}/lib/deps/inner`, "lib/deps/inner/"],
      [`${dir}/my lib`, "my lib/"],
      [`${dir}/q"#; [a]`, 'q"#; [a]/'],
    ]);
  });

  test("uncommitted changes and the docs, with submodule.recurse set in your git config: the tree docs git doesn't track yet too", async () => {
    dir = base();
    git(dir, "config", "submodule.recurse", "true");
    write(dir, { "src/job.ts": SEND, "docs/new.md": doc(...NODES) });
    const r = await review(io, dir, { kind: "worktree", path: dir });
    expect(r.docs.map((d) => [d.path, d.status])).toEqual([
      ["docs/new.md", "added"],
      ["docs/job.md", "unchanged"],
    ]);
    expect((await docsNaming(io, dir, [])).map((d) => d.path)).toEqual([
      "docs/job.md",
      "docs/new.md",
    ]);
  });

  test("a tree doc changed in no node's words is a file to check: renamed alone, by its fence; one with a word of a node changed is its nodes' alone", async () => {
    const says = doc(...NODES);
    const files = async (path: string, text: string) => {
      dir = repo({ "docs/job.md": says, "src/job.ts": JOB });
      git(dir, "checkout", "-qb", "wt/doc");
      git(dir, "rm", "-q", "docs/job.md");
      commit(dir, { [path]: text }, "doc");
      const r = await wt("wt/doc");
      expect(r.docs.map((d) => d.path)).toEqual([path]);
      return [r.files.map((f) => [f.path, f.status]), checksOf(r).length > 0];
    };
    expect(await files("docs/work.md", says)).toEqual([
      [["docs/work.md", "renamed"]],
      true,
    ]);
    expect(
      await files("docs/job.md", says.replace("```text", "```tree"))
    ).toEqual([[["docs/job.md", "modified"]], true]);
    // Its title is read with its first node
    expect(await files("docs/job.md", says.replace(/^# /, "# The "))).toEqual([
      [],
      true,
    ]);
    expect(await files("docs/job.md", says.replace("send", "send on"))).toEqual(
      [[], true]
    );
  });

  test("a repo inside that is no submodule says its files are in no review, and is marked by its commit, before it's added and after", async () => {
    dir = base();
    const inside = write(`${dir}/nested`, { "evil.ts": "one\n" });
    git(inside, "init", "-qb", "main");
    const here: Target = { kind: "worktree", path: dir };
    const read = async (target: Target) => {
      const r = await review(io, dir, target);
      const f = r.files.find((x) => x.path === "nested")!;
      return { f, r, mark: changeMark(f, f.hunks.length ? 0 : -1) };
    };
    // git won't add one with no commit
    const none = await read(here);
    expect(none.f).toEqual({
      path: "nested",
      status: "added",
      hunks: [],
      unread:
        "a git repo of its own, no submodule, with no commit: git won't add it",
    });
    const first = commit(inside, { "evil.ts": "one\n" });
    const loose = await read(here);
    expect(loose.f.hunks[0]!.lines).toEqual([`+Subproject commit ${first}`]);
    const why =
      "a git repo of its own, no submodule: its files are in no review";
    expect(loose.f.unread).toBe(why);
    // Another commit in it is another change to check
    const next = commit(inside, { "evil.ts": "two\n" });
    const moved = await read(here);
    expect(new Set([none.mark, loose.mark, moved.mark]).size).toBe(3);

    git(dir, "checkout", "-qb", "wt/nested");
    git(dir, "add", "-A");
    expect((await read(here)).mark).toBe(moved.mark);
    git(dir, "commit", "-qm", "nested");
    const { f, r, mark } = await read({ kind: "branch", name: "wt/nested" });
    expect([f.unread, f.hunks[0]!.lines, mark]).toEqual([
      why,
      [`+Subproject commit ${next}`],
      moved.mark,
    ]);
    expect(r.needless ?? []).toEqual([]);
    expect(r.flags.map((x) => x.text)).toEqual([`nested: ${why}`]);
    const rev = git(dir, "rev-parse", "HEAD").trim();
    expect((await read({ kind: "commit", rev })).f.unread).toBe(why);

    // A submodule's files are in its own part
    git(dir, "rm", "-qf", "--cached", "nested");
    const lib = repo({ "a.ts": "a\n" });
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "lib");
    const sub = await review(io, dir, { kind: "branch", name: "wt/nested" });
    const its = sub.files.find((x) => x.path === "lib")!;
    expect([its.unread, sub.needless]).toEqual([
      undefined,
      expect.arrayContaining([{ file: "lib", hunks: [0], why: "submodules" }]),
    ]);
  });

  test("a submodule moved on a branch is a change there, even one its .gitmodules sets to ignore", async () => {
    dir = base();
    git(dir, "submodule", "add", "-q", repo({ "lib.ts": "one\n" }), "lib");
    git(dir, "config", "-f", ".gitmodules", "submodule.lib.ignore", "all");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "lib");
    git(dir, "checkout", "-qb", "wt/lib");
    commit(`${dir}/lib`, { "lib.ts": "two\n" });
    git(dir, "add", "-f", "lib");
    git(dir, "commit", "-qm", "move lib");
    const r = await wt("wt/lib");
    expect(r.files.map((f) => [f.path, f.status])).toEqual([
      ["lib", "modified"],
    ]);
    expect((await catalog(io, dir)).variants.map((v) => v.id)).toContain(
      "branch:wt/lib"
    );
  });

  test("a clone that lacks where a branch left main says so, with the command that fetches it, never the whole repo as new", async () => {
    const origin = base();
    branch(origin, "wt/send", { "src/job.ts": SEND });
    for (const n of [1, 2, 3]) {
      commit(origin, { "src/more.ts": `${n}\n` });
    }
    const send: Target = { kind: "branch", name: "wt/send" };
    const head: Target = { kind: "commit", rev: "HEAD" };
    for (const [target, ...how] of [
      [send, "--depth=1"],
      [send, "--depth=1", "--no-single-branch"],
      [send, "--single-branch"],
      [head, "--depth=1"],
    ] as const) {
      dir = `${scratch()}/clone`;
      git(
        origin,
        "clone",
        "-q",
        ...how,
        "-b",
        "wt/send",
        `file://${origin}`,
        dir
      );
      // The branch stays in the catalog, so its review can say why
      expect((await catalog(io, dir)).variants.map((v) => v.id)).toEqual([
        "branch:wt/send",
      ]);
      const said = await review(io, dir, target).then(
        () => "",
        (e: Error) => e.message
      );
      expect(said).toContain("the whole repo would read as new");
      execFileSync("sh", ["-c", said.slice(said.lastIndexOf(": ") + 2)], {
        cwd: dir,
        stdio: "ignore",
      });
      expect((await review(io, dir, target)).files.map((f) => f.path)).toEqual([
        "src/job.ts",
      ]);
    }
  });

  test("a tree doc that is one no more, or a plain file that becomes one, has its lines read too: no tree holds what the plain file says", async () => {
    const PLAIN = "# Notes\n\nWords, no tree.\n";
    dir = repo({ "docs/job.md": doc(...NODES), "docs/notes.md": PLAIN });
    git(dir, "checkout", "-qb", "wt/docs");
    commit(dir, {
      "docs/job.md": `# Uploads\n\nAll of it is deleted.\n`,
      "docs/notes.md": doc(...NODES),
      "docs/new.md": doc(...NODES),
    });
    const r = await wt("wt/docs");
    expect(r.docs.map((d) => [d.path, d.status])).toEqual([
      ["docs/job.md", "modified"],
      ["docs/new.md", "added"],
      ["docs/notes.md", "modified"],
    ]);
    const lines = new Map(
      r.files.map((f) => [f.path, f.hunks.flatMap((h) => h.lines)])
    );
    expect([...lines.keys()]).toEqual(["docs/job.md", "docs/notes.md"]);
    expect(lines.get("docs/job.md")).toContain("+All of it is deleted.");
    expect(lines.get("docs/notes.md")).toContain("-Words, no tree.");
    // As a plain doc's lines, they ask for no node
    expect(r.flags.filter((f) => f.kind === "unexplained")).toEqual([]);
  });

  test("a file that became a link is one change, its lines and the link's in one hunk; one that became binary has none", async () => {
    dir = base();
    git(dir, "checkout", "-qb", "wt/link");
    unlinkSync(`${dir}/src/job.ts`);
    symlinkSync("../docs/job.md", `${dir}/src/job.ts`);
    commit(dir, {});
    const r = await wt("wt/link");
    expect(r.files).toEqual([
      {
        path: "src/job.ts",
        status: "modified",
        retyped: true,
        hunks: [
          {
            old: 1,
            oldLines: JOB.split("\n").length - 1,
            new: 1,
            newLines: 1,
            context: "",
            lines: [
              ...JOB.trimEnd()
                .split("\n")
                .map((l) => `-${l}`),
              "+../docs/job.md",
              "\\ No newline at end of file",
            ],
          },
        ],
      },
    ]);
    git(dir, "checkout", "-qb", "wt/back");
    unlinkSync(`${dir}/src/job.ts`);
    commit(dir, { "src/job.ts": "\0\n" });
    const back = await review(io, dir, { kind: "commit", rev: "HEAD" });
    expect(back.files).toEqual([
      {
        path: "src/job.ts",
        status: "modified",
        retyped: true,
        binary: true,
        blob: git(dir, "rev-parse", "HEAD:src/job.ts").trim(),
        hunks: [],
      },
    ]);
  });

  test("a repo whose ids are SHA-256: no commit yet, the first one, and a branch from it", async () => {
    dir = scratch();
    git(dir, "init", "-qb", "main", "--object-format=sha256");
    write(dir, { "src/job.ts": JOB });
    const files = async (target: Target) =>
      (await review(io, dir, target)).files.map((f) => [f.path, f.status]);
    const all = [["src/job.ts", "added"]];
    expect(await files({ kind: "worktree", path: dir })).toEqual(all);
    commit(dir, {});
    expect(await files({ kind: "commit", rev: "HEAD" })).toEqual(all);
    branch(dir, "wt/send", { "src/job.ts": SEND });
    expect(await files({ kind: "branch", name: "wt/send" })).toEqual([
      ["src/job.ts", "modified"],
    ]);
  });

  test("a branch with no history in common with main is all new, as nothing is left to fetch", async () => {
    dir = base();
    git(dir, "checkout", "-q", "--orphan", "pages");
    git(dir, "rm", "-rqf", ".");
    commit(dir, { "index.html": "hi\n" });
    expect((await wt("pages")).files.map((f) => [f.path, f.status])).toEqual([
      ["index.html", "added"],
    ]);
  });

  test("one submodule git can't read stops no review: a repo added with no .gitmodules, a .gitmodules in conflict, a git folder gone", async () => {
    const lib = repo({ "a.ts": "export const a = 1\n" });
    // A repo inside, added as git add -A adds one: no submodule, as nothing names it one
    dir = base();
    mkdirSync(`${dir}/nested`);
    repo({ "a.ts": "export const a = 1\n" }, `${dir}/nested`);
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "nested");
    write(dir, { "src/job.ts": SEND });
    expect(
      (await review(io, dir, await targetOf(io, dir))).files.map((f) => f.path)
    ).toEqual(["src/job.ts"]);
    expect(await submodules(io, dir)).toEqual([]);

    // Two branches that each add a submodule, merged
    dir = base();
    git(dir, "checkout", "-qb", "wt/one");
    git(dir, "submodule", "add", "-q", lib, "one");
    git(dir, "commit", "-qm", "one");
    git(dir, "checkout", "-qb", "wt/two", "main");
    git(dir, "submodule", "add", "-q", lib, "two");
    git(dir, "commit", "-qm", "two");
    expect(() => git(dir, "merge", "wt/one")).toThrow("merge wt/one");
    expect(git(dir, "status", "--short")).toContain("AA .gitmodules");
    expect((await submodules(io, dir)).map(([, p]) => p)).toEqual([
      "one/",
      "two/",
    ]);

    // Its git folder deleted by hand: left out, the other read
    dir = base();
    git(dir, "submodule", "add", "-q", lib, "one");
    git(dir, "submodule", "add", "-q", lib, "two");
    git(dir, "commit", "-qm", "both");
    rmSync(`${dir}/.git/modules/one`, { recursive: true });
    expect((await submodules(io, dir)).map(([, p]) => p)).toEqual(["two/"]);
  });

  test("a branch in the repo and in its submodules reviews as one group", async () => {
    const lib = repo({
      "lib.ts": "export function load() {\n  return 1\n}\n",
      "docs/lib.md": t(
        "# Lib",
        "```text",
        "Lib",
        "└── load → lib.ts#load",
        "```",
        ""
      ),
    });
    dir = base();
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "add lib");
    branch(dir, "wt/x", { "src/job.ts": JOB.replace("slots[0]", "slots[1]") });
    git(`${dir}/lib`, "checkout", "-qb", "wt/x");
    commit(`${dir}/lib`, {
      "lib.ts": "export function load() {\n  return 2\n}\n",
    });
    const r = await review(io, dir, { kind: "branch", name: "wt/x" });
    expect(r.repos.map((x) => x.path)).toEqual(["", "lib"]);
    expect(r.files.map((f) => f.path)).toEqual(["src/job.ts", "lib/lib.ts"]);
    expect(r.links.map((l) => [l.file, l.doc, l.node])).toEqual([
      ["src/job.ts", "docs/job.md", "0.0"],
      ["lib/lib.ts", "lib/docs/lib.md", "0.0"],
    ]);
    expect(r.flags).toEqual([]);
  });

  test("a submodule's commit, and a range of its commits, review in the submodule, by their paths from the top", async () => {
    dir = base();
    git(dir, "submodule", "add", "-q", repo({ "lib.ts": "one\n" }), "lib");
    git(dir, "commit", "-qm", "add lib");
    const from = git(`${dir}/lib`, "rev-parse", "HEAD").trim();
    commit(`${dir}/lib`, { "lib.ts": "two\n" });
    const rev = commit(`${dir}/lib`, { "more.ts": "more\n" });
    const read = async (target: Target) => {
      const r = await review(io, dir, target);
      return [r.repos.map((x) => x.path), r.files.map((f) => f.path)];
    };
    expect(await read({ kind: "commit", rev })).toEqual([
      ["lib"],
      ["lib/more.ts"],
    ]);
    expect(await read({ kind: "commit", rev, from })).toEqual([
      ["lib"],
      ["lib/lib.ts", "lib/more.ts"],
    ]);
    await expect(read({ kind: "commit", rev: "a".repeat(40) })).rejects.toThrow(
      "single revision"
    );
  });
});

/** The repo's git, each command it's asked written down. */
const heard = () => {
  const asked: string[] = [];
  const told: Io = {
    ...io,
    git: (args) => (asked.push(args.join(" ")), io.git(args)),
  };
  return { asked, told };
};

test("a review asks git for each thing once, however many of its parts need it", async () => {
  dir = base();
  branch(dir, "wt/send", { "src/job.ts": SEND });
  const { asked, told } = heard();
  const r = await review(told, dir, { kind: "branch", name: "wt/send" });
  expect(r.files.map((f) => f.path)).toEqual(["src/job.ts"]);
  expect(asked.filter((a, i) => asked.indexOf(a) !== i)).toEqual([]);
});

test("the files are listed to resolve a reference only where a doc's words hold the name asked for", async () => {
  dir = base();
  const { asked, told } = heard();
  // Every file of the checkout listed, not its docs alone
  const lists = () => asked.filter((a) => a.endsWith("--exclude-standard"));
  expect(await docsNaming(told, dir, ["src/other.ts"])).toEqual([]);
  expect(lists()).toEqual([]);
  expect(await docsNaming(told, dir, ["src/job.ts"])).toHaveLength(1);
  expect(lists()).toHaveLength(1);
});

test("the tree docs that name given files, across the repo and its submodules, as the review reads their references", async () => {
  const lib = repo({
    "lib.ts": "export function load() {\n  return 1\n}\n",
    "docs/lib.md": t(
      "# Lib",
      "```text",
      "Lib",
      "└── load → lib.ts#load",
      "```",
      ""
    ),
  });
  dir = base();
  git(dir, "submodule", "add", "-q", lib, "lib");
  git(dir, "commit", "-qm", "add lib");
  git(dir, "config", "color.ui", "always");
  expect(await docsNaming(io, dir, ["lib/lib.ts", "src/job.ts"])).toEqual([
    {
      path: "docs/job.md",
      title: "Uploads",
      nodes: [
        {
          id: "0",
          at: "docs/job.md#Upload job",
          label: "Upload job",
          refs: ["src/job.ts"],
        },
        {
          id: "0.0",
          at: "docs/job.md#pick the batch",
          label: "pick the batch",
          refs: ["src/job.ts#pick"],
        },
        {
          id: "0.1",
          at: "docs/job.md#send it",
          label: "send it",
          refs: ["src/job.ts#send"],
        },
      ],
    },
    {
      path: "lib/docs/lib.md",
      title: "Lib",
      nodes: [
        {
          id: "0.0",
          at: "lib/docs/lib.md#load",
          label: "load",
          refs: ["lib.ts#load"],
        },
      ],
    },
  ]);
  expect((await docsNaming(io, dir, [])).map((d) => [d.path, d.nodes])).toEqual(
    [
      ["docs/job.md", []],
      ["lib/docs/lib.md", []],
    ]
  );
});

test("docsNaming checks only the references that can name a given file, so a big repo answers fast", async () => {
  dir = base();
  const blob = git(dir, "rev-parse", "HEAD:src/job.ts").trim();
  const info = Array.from(
    { length: 70_000 },
    (_, i) => `100644 ${blob}\tpkg${i % 700}/f${i}.ts`
  ).join("\n");
  execFileSync("git", ["-C", dir, "update-index", "--index-info"], {
    input: info,
  });
  const refs = Array.from(
    { length: 3000 },
    (_, i) => `├── step ${i} → f${i}.ts#a`
  );
  // Checking each of 3000 short references against all 70,000 files would take seconds
  write(dir, {
    "docs/many.md": t(
      "# Many",
      "```text",
      "Many",
      ...refs,
      "└── last",
      "```",
      ""
    ),
  });
  const took = await cost(async () => {
    expect((await docsNaming(io, dir, [])).map((d) => d.path)).toEqual([
      "docs/job.md",
      "docs/many.md",
    ]);
    expect(
      (await docsNaming(io, dir, ["src/job.ts"])).map((d) => d.path)
    ).toEqual(["docs/job.md"]);
  });
  expect(took).toBeLessThan(500);
});

test("a short reference is found among the files of its name, so a big repo reviews fast", async () => {
  dir = base();
  const blob = git(dir, "rev-parse", "HEAD:src/job.ts").trim();
  const info = Array.from(
    { length: 50_000 },
    (_, i) => `100644 ${blob}\tpkg${i % 500}/f${i}.ts`
  ).join("\n");
  execFileSync("git", ["-C", dir, "update-index", "--index-info"], {
    input: info,
  });
  write(dir, {
    "docs/many.md": t(
      "# Many",
      "```text",
      "Many",
      ...Array.from({ length: 400 }, (_, i) => `├── step ${i} → f${i}.ts#send`),
      "└── last",
      "```",
      ""
    ),
  });
  git(dir, "add", "docs/many.md");
  git(dir, "commit", "-qm", "many");
  git(dir, "checkout", "-qb", "wt/send");
  write(dir, { "src/job.ts": SEND });
  git(dir, "add", "src/job.ts");
  git(dir, "commit", "-qm", "send");
  // Checking 400 short references against all 50,000 files, on each side and again for stale ones, took seconds
  const took = await cost(async () => {
    const r = await wt("wt/send");
    expect(r.links.map((l) => [l.doc, l.node])).toEqual([
      ["docs/job.md", "0.1"],
    ]);
    expect(r.flags).toEqual([]);
  });
  expect(took).toBeLessThan(500);
});

test("the catalog and a review run at most 8 git commands at once, across branches and submodules", async () => {
  dir = base();
  for (let i = 0; i < 12; i++) {
    branch(dir, `wt/b${i}`, { "src/job.ts": SEND.replace("> 0", `> ${i}`) });
  }
  const lib = repo({
    "docs/lib.md": t("# Lib", "```text", "Lib", "└── load", "```", ""),
  });
  for (let i = 0; i < 10; i++) {
    git(dir, "submodule", "add", "-q", lib, `lib${i}`);
  }
  git(dir, "commit", "-qm", "libs");
  let now = 0;
  let most = 0;
  const counted: Io = {
    ...io,
    git: async (args) => {
      most = Math.max(most, ++now);
      try {
        return await io.git(args);
      } finally {
        now--;
      }
    },
  };
  expect((await catalog(counted, dir)).variants).toHaveLength(12);
  expect(most).toBeLessThanOrEqual(8);
  for (let i = 0; i < 10; i++) {
    git(`${dir}/lib${i}`, "branch", "wt/b0");
  }
  most = 0;
  const whole = await review(counted, dir, { kind: "branch", name: "wt/b0" });
  expect(whole.repos.map((r) => r.path)).toEqual([
    "",
    ...Array.from({ length: 10 }, (_, i) => `lib${i}`),
  ]);
  expect(most).toBeLessThanOrEqual(8);
});

test("the catalog: every flow with its tree and what it attaches, the root, and the branches and worktrees that change each", async () => {
  dir = base();
  branch(dir, "wt/a", {
    "docs/job.md": doc(...NODES).replace("send it", "send them"),
  });
  branch(dir, "wt/b", { "src/job.ts": SEND });
  write(dir, {
    "docs/new.md": t(
      "# New",
      "```text",
      "New flow",
      "└── a step → [[docs/job#send it]]",
      "```",
      ""
    ),
  });
  const c = await catalog(io, dir);
  expect(c.variants.map((v) => [v.id, v.label, v.repos, v.docs])).toEqual([
    ["branch:wt/a", "wt/a", [""], ["docs/job.md"]],
    ["branch:wt/b", "wt/b", [""], []],
    [`worktree:${dir}`, "main · uncommitted", [""], ["docs/new.md"]],
  ]);
  expect(c.root).toBe("docs/new.md");
  expect(c.flows.map(({ tree: _, ...f }) => f)).toEqual([
    {
      path: "docs/job.md",
      title: "Uploads",
      attach: [],
      variants: ["branch:wt/a"],
    },
    {
      path: "docs/new.md",
      title: "New",
      attach: [{ node: "0.0", doc: "docs/job.md", at: "send it" }],
      variants: [`worktree:${dir}`],
    },
  ]);
  expect(c.flows[1]!.tree).toBe(
    t("```text", "New flow", "└── a step → [[docs/job#send it]]", "```")
  );
});
