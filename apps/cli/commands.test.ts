import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { describe, expect, test } from "vitest";

import { help, list, writes } from "./commands";
import { Misused } from "./shared/command";
import { CLI } from "./shared/fixture";
import { data, PRE, run, say, TOUR, workspace } from "./shared/workspace";

/** Every command, as treefy --help lists it. */
const NAMES = [...list().matchAll(/^ {2}treefy (\w+) /gm)].map((m) => m[1]!);

describe("treefy's help", () => {
  test("a line a command, on stdout; a command's own help says each way to call it", async () => {
    const [code, all] = run(["--help"], ".");
    expect([code, all]).toEqual([0, help()]);
    expect(NAMES).toHaveLength(34);
    expect(all.split("\n").every((l) => l.length <= 130)).toBe(true);
    for (const name of NAMES) {
      const own = await say(".", [name, "--help"]);
      expect(own).toMatch(new RegExp(`^usage: treefy ${name}`));
      expect(await say(".", ["help", name])).toBe(own);
    }
  });

  test("the server for MCP clients is a shell's to start, its help a command's like any", async () => {
    expect(run(["mcp", "--help"], ".")).toEqual([
      0,
      await say(".", ["help", "mcp"]),
    ]);
    expect(await say(".", ["help", "mcp"])).toMatch(/^usage: treefy mcp\n/);
    await expect(say(".", ["mcp", "now"])).rejects.toThrow(Misused);
  });

  test("no command, or none by that name, is misuse: exit 2, saying where the commands are", () => {
    const [none, all] = run([], ".");
    // The plugin finds treefy draw in it (mod/register.tsx)
    expect([none, all.includes("treefy draw")]).toEqual([2, true]);
    expect(run(["nope"], ".")).toEqual([
      2,
      "no command nope: treefy --help lists them\n",
    ]);
  });

  test("a call none of a command's ways fits says them, and exits 2; one refused says why, and exits 1", async () => {
    const dir = fx.repo({ "a.ts": "a\n" });
    for (const words of [
      ["doc"],
      ["doc", "get"],
      ["node", "get", "docs/a.md"],
      ["node", "add", "docs/a.md#x", "--before", "docs/a.md#y", "--after", "z"],
      ["section", "set", "#x"],
      ["flag", "set"],
      ["note", "nope"],
      ["tour", "move", "1"],
      ["pr", "get"],
      ["symbol"],
      ["verdict", "--nope"],
      ["order", "set"],
      ["task", "set"],
    ]) {
      await expect(say(dir, words)).rejects.toThrow(Misused);
    }
    const [code, why] = run(["verdict", "--nope"], dir);
    expect([code, why.includes("usage: treefy verdict [<change>]")]).toEqual([
      2,
      true,
    ]);
    const out = fx.scratch();
    expect(run(["docs"], out)).toEqual([1, `treefy: no git repo at ${out}\n`]);
    expect(run(["doc", "get", "docs/a.md"], dir)).toEqual([
      1,
      "treefy: docs/a.md: no such file: treefy docs lists the tree docs\n",
    ]);
  });
});

test("which calls change something, so a client asks before them: never one that reads, nor a command's help", () => {
  const all = [
    ["docs", "a.ts"],
    ["doc", "get", "a.md"],
    ["nodes", "a.md"],
    ["tour"],
    ["tour", "wt/x"],
    ["tour", "get", "2"],
    ["notes", "--all"],
    ["doubt"],
    ["doubt", "get", "x"],
    ["task", "wt/x"],
    ["order"],
    ["link"],
    ["review", "--body"],
    ["verdict"],
    ["clean"],
    ["node", "--help"],
    ["nope"],
  ].filter(writes);
  expect(all).toEqual([]);
  const some = [
    ["doc", "edit", "a.md"],
    ["node", "move", "a.md#x"],
    ["section", "delete", "a.md#x"],
    ["tour", "--write", "-"],
    ["notes", "--resolve", "x"],
    ["doubt", "a.ts:1", "why"],
    ["doubt", "--drop", "x"],
    ["task", "--says", "x"],
    ["task", "delete"],
    ["order", "wt/x"],
    ["link", "a", "../a"],
    ["review", "--comments", "out"],
    ["files", "main", "url", "body.md"],
    ["clean", "--yes"],
    ["init"],
  ];
  expect(some.filter((w) => !writes(w))).toEqual([]);
});

test("every command that reads says it in words, and with --json as data", async () => {
  const { wt } = workspace();
  fx.commit(wt, { "scripts/job.ts": "send([1])\n" }, "send one");
  // The commits first: a tour written in the second before one is older than it
  await say(wt, ["section", "set", "docs/job.md#send it", "Only full ones."]);
  fx.commit(wt, {}, "say why");
  await say(wt, ["tour", "set"], TOUR);
  await say(wt, ["prereview", "set"], PRE);
  await say(wt, ["task", "set", "--says", "Empty batches stay."]);
  const note = await data(wt, ["note", "add", "Why?", "--at", "src/job.ts"]);
  const doubt = await data(wt, ["doubt", "add", "src/job.ts:2", "One?"]);
  const [flag] = await data(wt, ["flags"]);
  const reads = [
    ["docs"],
    ["docs", "src/job.ts"],
    ["doc", "get", "docs/job.md"],
    ["nodes", "docs/job.md"],
    ["node", "get", "docs/job.md#send it"],
    ["section", "get", "docs/job.md#send it"],
    ["health"],
    ["link"],
    ["next"],
    ["review"],
    ["review", "wt/send"],
    ["flags"],
    ["flag", "get", flag.id],
    ["doubts"],
    ["doubt", "get", doubt.id],
    ["symbol", "send"],
    ["verdict"],
    ["notes"],
    ["notes", "--all"],
    ["notes", "--sessions"],
    ["notes", "--mine"],
    ["note", "get", note.id],
    ["tour"],
    ["tour", "get", "1"],
    ["prereview"],
    ["task"],
    ["clean"],
  ];
  for (const words of reads) {
    expect([words, writes(words)]).toEqual([words, false]);
    expect((await say(wt, words)).length).toBeGreaterThan(1);
    expect([words, typeof (await data(wt, words))]).toEqual([words, "object"]);
  }
  // Something left is exit 1, its data all the same
  const left = await say(wt, ["ready", "--json"]);
  expect(JSON.parse(left.replace(/^\[1\] /, ""))).toMatchObject({
    entry: "branch:wt/send",
    left: [
      { items: [`${flag.id} scripts/job.ts: 1 hunk no node explains`] },
      { text: "1 place the pre-review calls ✗" },
      { items: [`${note.id}: Why?`] },
    ],
  });
});

test("every command that writes gives what it wrote with --json, or what it took away", async () => {
  const { ws, wt } = workspace();
  const doubt = await data(wt, ["doubt", "add", "src/job.ts:2", "One?"]);
  // As the change's list has it
  expect((await data(wt, ["doubts"]))[0]).toEqual({
    ...doubt,
    file: "lib/src/job.ts",
  });
  expect(doubt).toMatchObject({ file: "src/job.ts", lines: [2, 2] });
  expect(await data(wt, ["doubt", "get", doubt.id])).toEqual(doubt);
  expect(await data(wt, ["doubt", "delete", doubt.id])).toEqual(doubt);
  const tour = await data(wt, ["tour", "set"], TOUR);
  expect(tour).toMatchObject({ entry: "branch:wt/send", steps: [{}, {}, {}] });
  expect(await data(wt, ["tour", "delete"])).toEqual(tour);
  expect((await data(wt, ["prereview", "set"], PRE)).steps).toHaveLength(2);
  const note = await data(wt, ["note", "add", "Why?"]);
  expect(await data(wt, ["notes", "--resolve", note.id])).toMatchObject({
    id: note.id,
    resolved: expect.any(String),
  });
  expect(await data(wt, ["link", "add", "far", "../../lib"])).toEqual({
    far: `${ws}/lib`,
  });
  expect(await data(wt, ["link", "delete", "far"])).toEqual({});
  await say(wt, ["task", "set", "--says", "Full ones alone."]);
  fx.git(`${ws}/lib`, "worktree", "remove", "--force", wt);
  fx.git(`${ws}/lib`, "branch", "-qD", "wt/send");
  const stale = await data(ws, ["clean"]);
  expect(stale.length).toBeGreaterThan(0);
  expect(await data(ws, ["clean", "--yes"])).toEqual(stale);
  expect(await data(ws, ["clean"])).toEqual([]);
});

test("the files a PR changes and a tree that changed, in the folder the command runs in", async () => {
  const dir = fx.repo({ "a.ts": "a\n", "a.md": "A\n└── b\n" });
  fx.git(dir, "checkout", "-qb", "wt/x");
  fx.commit(dir, { "a.ts": "b\n", "a.md": "A\n└── c\n" });
  const url = "https://example.test/pull/1/files";
  const tree = await say(dir, ["files", "main", url]);
  expect(tree).toContain("+1 −1");
  const body = `${fx.scratch()}/body.md`;
  writeFileSync(body, "Why.\n\n## Changed files\n\nBye.\n");
  expect(await say(dir, ["files", "main", url, body])).toBe("");
  expect(readFileSync(body, "utf-8")).toContain(tree.trimEnd());
  const changed = t("```diff", " A", "-└── b", "+└── c", "```", "");
  expect(await say(dir, ["diff", "main:a.md", "a.md"])).toBe(changed);
});

describe("in a pipe", () => {
  /** A repo with a doc whose nodes are more than a pipe holds (64 KB); `piped`, a line of bash there, `$T` the CLI: what it prints, and its errors. */
  const made = () => {
    const dir = fx.repo({
      "big.md": t(
        "# Big",
        "",
        "```tree",
        "Big",
        ...Array.from(
          { length: 3000 },
          (_, i) => `├── step ${i} of a flow with a good many of them`
        ),
        "└── last",
        "```",
        ""
      ),
      "small.md": t("# Small", "", "```tree", "Small", "└── a", "```", ""),
    });
    return (line: string) => {
      const done = spawnSync("bash", ["-c", line], {
        cwd: dir,
        encoding: "utf-8",
        env: { ...process.env, T: CLI },
      });
      return [done.stdout, done.stderr];
    };
  };

  test("a reader that has enough ends the command quietly, its exit code its own, however long its output", () => {
    const piped = made();
    const codes = 'echo "${PIPESTATUS[0]}"';
    for (const doc of ["small.md", "big.md"]) {
      expect(piped(`bun "$T" nodes ${doc} | head -1`)[1]).toBe("");
      // One gone before the first word
      expect(piped(`bun "$T" nodes ${doc} --json | true; ${codes}`)).toEqual([
        "0\n",
        "",
      ]);
    }
    expect(piped(`bun "$T" ready | true; ${codes}`)).toEqual(["0\n", ""]);
    expect(piped(`bun "$T" nope 2>&1 | true; ${codes}`)).toEqual(["2\n", ""]);
  });

  test("a slow reader gets all of it", () => {
    const piped = made();
    const [size] = piped('bun "$T" nodes big.md > out; wc -c < out');
    expect(Number(size)).toBeGreaterThan(2 * 65_536);
    expect(piped('bun "$T" nodes big.md | (sleep 1; cat) | cmp - out')).toEqual(
      ["", ""]
    );
  });

  test("a disk that is full is an error, said", () => {
    expect(made()('bun "$T" nodes big.md > /dev/full; echo $?')).toEqual([
      "1\n",
      expect.stringMatching(/^treefy: ENOSPC/),
    ]);
  });
});

test("a command that's gone says what's there in its place, however it's called, and ends well; no list names it (ADR-166)", async () => {
  const { wt } = workspace();
  for (const words of [
    ["message"],
    ["message", "--write", "-"],
    ["message", "set", "Read the guard first.", "--of", "wt/send"],
    ["message", "--help"],
  ]) {
    expect(await say(wt, words, "The guard first.")).toBe(
      "treefy message is gone: the app shows the PR's own description. Put what your reviewer should know first at its top.\n"
    );
    expect(writes(words)).toBe(false);
  }
  expect(NAMES).not.toContain("message");
  expect(list(false)).not.toMatch(/^ {2}message /m);
});
