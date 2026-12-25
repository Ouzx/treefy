import { execFile, execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { promisify } from "node:util";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { data, say, workspace } from "../shared/workspace";

const UPLOAD = t(
  "# Uploads",
  "",
  "```tree",
  "Upload job",
  "├── 1. Send it",
  "└── 2. Try again ← see [[docs/wait#Hold on]]",
  "```",
  "",
  "## Send it",
  "",
  "Never an empty batch: src/upload.ts#send.",
  ""
);
const WAIT = t(
  "# Waits",
  "",
  "```tree",
  "Wait",
  "├── Hold on",
  "└── Give up",
  "```",
  ""
);
const made = () =>
  fx.repo({
    "src/upload.ts": "export const send = 1;\n",
    "docs/index.md": t(
      "# App",
      "",
      "```tree",
      "App",
      "├── Uploads → [[docs/upload]]",
      "└── Waits → [[docs/wait]]",
      "```",
      ""
    ),
    "docs/upload.md": UPLOAD,
    "docs/wait.md": WAIT,
  });
const at = (dir: string, path: string) =>
  readFileSync(`${dir}/${path}`, "utf-8");

describe("one node of a tree doc", () => {
  test("each by its name, which reads it back: with its section, its code and what's around it, or as the tree set takes", async () => {
    const dir = made();
    expect(await say(dir, ["nodes", "docs/upload.md"])).toBe(
      "docs/upload.md#Upload job\ndocs/upload.md#Send it\ndocs/upload.md#Try again\n"
    );
    // From a folder inside, a name from the repo's top holds too
    expect(
      await data(`${dir}/src`, ["node", "get", "docs/upload.md#Send it"])
    ).toEqual({
      at: "docs/upload.md#Send it",
      label: "Send it",
      line: "1. Send it",
      notes: [],
      section: "Never an empty batch: src/upload.ts#send.",
      code: ["src/upload.ts#send"],
      attach: [],
      under: "docs/upload.md#Upload job",
      kids: [],
      tree: "1. Send it\n",
    });
    const root = await say(dir, ["node", "get", "docs/upload.md#"]);
    expect(root).toContain("Upload job\n├── 1. Send it\n");
    await say(dir, ["node", "set", "docs/upload.md#"], root);
    expect(at(dir, "docs/upload.md")).toBe(UPLOAD);
    expect(await data(dir, ["nodes", "docs/wait.md"])).toHaveLength(3);
  });

  test("added under one or beside one, from its words or stdin; the reply says its name", async () => {
    const dir = made();
    expect(
      await say(dir, ["node", "add", "docs/wait.md#Give up", "Alert → a page"])
    ).toBe("Wrote docs/wait.md.\ndocs/wait.md#Alert\n");
    expect(
      await data(
        dir,
        ["node", "add", "--before", "docs/wait.md#Give up", "-"],
        "Wait longer\nAnd longer\n"
      )
    ).toEqual({
      wrote: ["docs/wait.md"],
      deleted: [],
      nodes: ["docs/wait.md#Wait longer", "docs/wait.md#And longer"],
      flags: [],
    });
    expect(at(dir, "docs/wait.md")).toContain(
      "├── Hold on\n├── Wait longer\n├── And longer\n└── Give up\n    └── Alert → a page\n"
    );
  });

  test("renamed, its section and every link to it follow; moved to another doc, they go along", async () => {
    const dir = made();
    expect(
      await say(dir, [
        "node",
        "set",
        "docs/wait.md#Hold on",
        "--label",
        "Pause",
      ])
    ).toBe("Wrote docs/wait.md, docs/upload.md.\ndocs/wait.md#Pause\n");
    expect(at(dir, "docs/upload.md")).toContain("see [[docs/wait#Pause]]");
    await say(dir, [
      "node",
      "set",
      "docs/upload.md#Send it",
      "--label",
      "Ship",
    ]);
    expect(at(dir, "docs/upload.md")).toContain("## Ship\n\nNever an empty");
    expect(
      await say(dir, [
        "node",
        "move",
        "docs/upload.md › Ship",
        "--after",
        "docs/wait.md › Pause",
      ])
    ).toBe("Wrote docs/upload.md, docs/wait.md.\ndocs/wait.md#Ship\n");
    expect(at(dir, "docs/wait.md")).toContain("├── Pause\n├── 1. Ship\n");
    expect(at(dir, "docs/wait.md")).toContain("## Ship\n\nNever an empty");
    expect(at(dir, "docs/upload.md")).not.toContain("Ship");
  });

  test("a line given with no number keeps the node's; what else it leaves out is said, the name last", async () => {
    const dir = made();
    await say(
      dir,
      ["node", "set", "docs/upload.md#Send it"],
      "1. ① Send it\n│     once"
    );
    expect(
      await say(dir, [
        "node",
        "set",
        "docs/upload.md#Send it",
        "Send it → sent",
      ])
    ).toBe(
      "Wrote docs/upload.md; gone with that: ①, 1 note line.\ndocs/upload.md#Send it\n"
    );
    expect(at(dir, "docs/upload.md")).toContain("├── 1. Send it → sent\n");
  });

  test("a case's part of the code that fits two places there is flagged as it's written, with how to mend it", async () => {
    const dir = fx.repo({
      "src/job.ts":
        "export function send() {\n  if (a) {\n    return 1;\n  }\n  return 2;\n}\n",
      "docs/index.md":
        "# Jobs\n\n```tree\njobs → src/job.ts#send\n└── none\n```\n",
    });
    expect(
      await say(dir, ["node", "set", "docs/index.md#none", "none #`return`"])
    ).toBe(
      `${t(
        "Wrote docs/index.md; the review flags it, each with its fix:",
        "- docs/index.md › none: #`return`: starts 2 places in send of src/job.ts, lines 3 and 5 → copy the words its one place starts with, a few more where two start so, or drop it",
        "docs/index.md#none"
      )}\n`
    );
    expect(
      await say(dir, ["node", "set", "docs/index.md#none", "none #`return 1`"])
    ).toBe("Wrote docs/index.md.\ndocs/index.md#none\n");
  });

  test("deleted, its sections said; a link left to it is named with its fix, in whatever doc", async () => {
    const dir = made();
    expect(await say(dir, ["node", "delete", "docs/upload.md#Send it"])).toBe(
      "Wrote docs/upload.md; 1 section gone with it: Send it.\n"
    );
    expect(await say(dir, ["node", "delete", "docs/wait.md#Hold on"])).toBe(
      t(
        "Wrote docs/wait.md; the review flags it, each with its fix:",
        "- docs/upload.md › Try again: [[docs/wait#Hold on]]: no Hold on in docs/wait.md → point it at what exists, or drop it",
        ""
      )
    );
    await expect(
      say(dir, ["node", "delete", "docs/upload.md#Try again"])
    ).rejects.toThrow("docs/upload.md: a tree doc keeps a node under its root");
  });

  test("a problem writes nothing, and says what to do", async () => {
    const dir = made();
    const refused = async (...words: string[]) =>
      expect(say(dir, words)).rejects;
    await (
      await refused("node", "get", "docs/wait.md#nope")
    ).toThrow('no node "nope" in its tree: treefy nodes lists them');
    await (
      await refused("node", "add", "docs/wait.md#Hold on", "")
    ).toThrow("docs/wait.md: no node given");
    await (
      await refused(
        "node",
        "move",
        "docs/wait.md#Hold on",
        "docs/wait.md#Hold on"
      )
    ).toThrow("under itself");
    await (
      await refused("nodes", "src/upload.ts")
    ).toThrow("src/upload.ts: not a tree doc: treefy docs lists them");
    expect(fx.git(dir, "status", "--porcelain")).toBe("");
  });
});

describe("a write that loses nothing", () => {
  test("a doc that can't be written where it moves stays where it is, its links as they were", async () => {
    const dir = made();
    mkdirSync(`${dir}/docs/far.md`);
    await expect(
      say(dir, ["doc", "move", "docs/wait.md", "docs/far.md"])
    ).rejects.toThrow(/EISDIR|ENOTEMPTY|EPERM/);
    expect(at(dir, "docs/wait.md")).toBe(WAIT);
    expect(fx.git(dir, "status", "--porcelain")).toBe("");
    expect(readdirSync(`${dir}/docs`).sort()).toEqual([
      "far.md",
      "index.md",
      "upload.md",
      "wait.md",
    ]);
  });

  test("a doc that isn't UTF-8 is written by none, itself or for a link in it: its other words would be lost", async () => {
    const dir = made();
    const latin = Buffer.concat([
      Buffer.from(at(dir, "docs/upload.md")),
      Buffer.from([0xfe, 0xfd, 0x0a]),
    ]);
    writeFileSync(`${dir}/docs/upload.md`, latin);
    for (const words of [
      ["node", "set", "docs/upload.md#Send it", "--label", "Ship it"],
      // The doc links to this one
      ["node", "set", "docs/wait.md#Hold on", "--label", "Wait on"],
      ["doc", "move", "docs/upload.md", "docs/up.md"],
    ]) {
      await expect(say(dir, words)).rejects.toThrow(
        "docs/upload.md is not UTF-8, so writing it would lose words: save it as UTF-8 first"
      );
    }
    expect(readFileSync(`${dir}/docs/upload.md`).equals(latin)).toBe(true);
    expect([at(dir, "docs/wait.md"), existsSync(`${dir}/docs/up.md`)]).toEqual([
      WAIT,
      false,
    ]);
  });

  test("two agents writing one doc at once: each finds what the other wrote", async () => {
    const dir = made();
    const names = Array.from({ length: 6 }, (_, i) => `Pause ${i}`);
    await Promise.all(
      names.map((n) =>
        promisify(execFile)(
          "bun",
          [CLI, "node", "add", "docs/wait.md#Hold on", n],
          { cwd: dir }
        )
      )
    );
    const all = await say(dir, ["nodes", "docs/wait.md"]);
    expect(names.filter((n) => !all.includes(`#${n}\n`))).toEqual([]);
  });

  test("a write stopped so long that another agent took its turn writes nothing over what that one wrote", async () => {
    const dir = made();
    const lock = `${dir}/.git/treefy-docs.lock`;
    // As it looks for the docs, another agent finds its lock old, and writes the doc
    const real = execFileSync("sh", ["-c", "command -v git"], {
      encoding: "utf-8",
    }).trim();
    const bin = fx.scratch();
    writeFileSync(
      `${bin}/git`,
      `#!/bin/sh\ncase " $* " in *" grep "*) rm "${lock}"; : > "${lock}"; echo "Theirs." >> "${dir}/docs/wait.md";; esac\nexec "${real}" "$@"\n`,
      { mode: 0o755 }
    );
    const ran = promisify(execFile)(
      "bun",
      [CLI, "node", "add", "docs/wait.md#Hold on", "Mine"],
      {
        cwd: dir,
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      }
    );
    await expect(ran).rejects.toThrow(
      "docs/wait.md: another treefy wrote here meanwhile, so nothing is written: ask again"
    );
    expect(at(dir, "docs/wait.md")).toBe(`${WAIT}Theirs.\n`);
    expect([existsSync(lock), readdirSync(`${dir}/docs`).sort()]).toEqual([
      true,
      ["index.md", "upload.md", "wait.md"],
    ]);
  });

  test("a doc moved from a folder inside goes where its new path says as its old one was read", async () => {
    const dir = made();
    const src = `${dir}/src`;
    await say(src, ["doc", "move", "docs/wait.md", "docs/jobs/wait.md"]);
    expect(at(dir, "docs/jobs/wait.md")).toBe(WAIT);
    // One typed from that folder is from there
    await say(src, ["doc", "move", "../docs/jobs/wait.md", "wait.md"]);
    expect(at(dir, "src/wait.md")).toBe(WAIT);
  });

  test("in a workspace's repo, a doc by its path from the workspace; the links another repo has into it are said, with where to run", async () => {
    const { ws, wt } = workspace();
    const line =
      "- docs/index.md › uploads: [[lib/docs/job]]: no tree doc lib/docs/job → point it at what exists, or drop it";
    expect(
      await say(wt, ["doc", "move", "lib/docs/job.md", "lib/docs/jobs/send.md"])
    ).toBe(
      `Deleted docs/job.md; wrote docs/jobs/send.md, docs/index.md; the review flags them, each with its fix:\n${line}, run in ${ws}\n`
    );
    expect(at(wt, "docs/jobs/send.md")).toContain("# Uploads");
    await say(wt, ["doc", "add", "lib/docs/new.md", "New", "New\n└── a"]);
    expect(existsSync(`${wt}/docs/new.md`)).toBe(true);
    // From the workspace's top its own doc is at hand
    expect(
      await say(ws, ["doc", "move", "lib/docs/job.md", "lib/docs/send.md"])
    ).toContain(`${line}\n`);
  });

  test("words may start with a dash, as a list does; an option there is none of is no word", async () => {
    const dir = made();
    const list = "- one\n- two";
    await say(dir, ["section", "set", "docs/wait.md#Hold on", list]);
    expect(await say(dir, ["section", "get", "docs/wait.md#Hold on"])).toBe(
      `${list}\n`
    );
    await say(dir, ["node", "add", "docs/wait.md#", "-1 → none left"]);
    expect(await say(dir, ["node", "get", "docs/wait.md#-1"])).toBe(
      "-1 → none left\n"
    );
    await expect(
      say(dir, ["section", "set", "docs/wait.md#Hold on", "--nope", "a b"])
    ).rejects.toThrow("Unknown option '--nope'");
  });
});

describe("a tree doc whole", () => {
  test("read as the tree doc set takes, or with its title and nodes as data", async () => {
    const dir = made();
    const tree = await say(dir, ["doc", "get", "docs/upload.md"]);
    expect(tree).toMatch(/^```tree\nUpload job\n/);
    await say(dir, ["doc", "set", "docs/upload.md"], tree);
    expect(at(dir, "docs/upload.md")).toBe(UPLOAD);
    expect(await data(dir, ["doc", "get", "docs/upload.md"])).toMatchObject({
      path: "docs/upload.md",
      title: "Uploads",
      nodes: [{ label: "Upload job" }, { label: "Send it" }, {}],
    });
  });

  test("its legend set alone, its title too", async () => {
    const dir = made();
    await say(dir, [
      "doc",
      "set",
      "docs/wait.md",
      "--title",
      "Pauses",
      "--legend",
      "① must read",
    ]);
    expect(at(dir, "docs/wait.md")).toBe(
      WAIT.replace("# Waits", "# Pauses").replace(
        "Wait\n├",
        "Legend: ① must read\nWait\n├"
      )
    );
  });

  test("a tree given without the doc's legend takes it away, and says so; a node moved from under a must-read one too", async () => {
    const dir = made();
    const set = (tree: string, ...more: string[]) =>
      say(dir, ["doc", "set", "docs/wait.md", ...more], tree);
    expect(
      await set(
        "Legend: ① must read\nWait\n├── ① Hold on\n│   └── Ring\n└── Go"
      )
    ).toBe("Wrote docs/wait.md.\n");
    expect(
      await say(dir, [
        "node",
        "move",
        "docs/wait.md#Ring",
        "--after",
        "docs/wait.md#Go",
      ])
    ).toBe(
      "Wrote docs/wait.md; gone with that: must-read, from a node above it.\ndocs/wait.md#Ring\n"
    );
    const plain = "Wait\n├── ① Hold on\n└── Go";
    expect(await set(plain)).toBe(
      "Wrote docs/wait.md; gone with that: the legend's ① must read.\n"
    );
    await set(plain, "--legend", "① must read");
    expect(await set(plain, "--legend", "")).toBe("Wrote docs/wait.md.\n");
  });

  test("moved, the links to it follow; deleted, the arrows to it go", async () => {
    const dir = made();
    expect(
      await say(dir, ["doc", "move", "docs/wait.md", "docs/jobs/wait.md"])
    ).toBe(
      "Deleted docs/wait.md; wrote docs/jobs/wait.md, docs/index.md, docs/upload.md.\n"
    );
    expect(existsSync(`${dir}/docs/wait.md`)).toBe(false);
    expect(at(dir, "docs/jobs/wait.md")).toBe(WAIT);
    expect(at(dir, "docs/index.md")).toContain("[[docs/jobs/wait]]");
    expect(await data(dir, ["doc", "delete", "docs/jobs/wait.md"])).toEqual({
      wrote: ["docs/index.md", "docs/upload.md"],
      deleted: ["docs/jobs/wait.md"],
      flags: [],
    });
    expect(at(dir, "docs/upload.md")).toContain("└── 2. Try again\n");
    await expect(
      say(dir, ["doc", "move", "docs/upload.md", "../out.md"])
    ).rejects.toThrow("outside the repo");
  });
});

test("each doc as data, with the nodes that name a file only when one is asked about", async () => {
  const dir = made();
  expect((await data(dir, ["docs"]))[0]).toEqual({
    path: "docs/index.md",
    title: "App",
  });
  expect(await data(dir, ["docs", "src/upload.ts"])).toMatchObject([
    { path: "docs/upload.md", nodes: [{ at: "docs/upload.md#Send it" }] },
  ]);
});

test("a file by its path as treefy says it: from here, the repo's top, or its workspace's", async () => {
  const { wt } = workspace();
  fx.commit(wt, { "src/job.ts": "export const send = 2;\n" });
  for (const file of ["src/job.ts", "lib/src/job.ts"]) {
    expect(await say(wt, ["docs", file])).toContain("- send it (");
    expect(await data(`${wt}/docs`, ["docs", file])).toHaveLength(1);
    const { id } = await data(wt, ["doubt", "add", `${file}:1`, "Two?"]);
    expect(
      (await data(wt, ["doubt", "set", id, "--at", `${file}:1`])).file
    ).toBe("src/job.ts");
  }
  await expect(
    say(wt, ["doubt", "add", "app/src/job.ts:1", "Two?"])
  ).rejects.toThrow("no file app/src/job.ts");
});

test("a node's section read, set and deleted; the root's words with no label", async () => {
  const dir = made();
  const name = "docs/upload.md#Send it";
  const words = await say(dir, ["section", "get", name]);
  expect(words).toBe("Never an empty batch: src/upload.ts#send.\n");
  await say(dir, ["section", "set", name], words);
  expect(at(dir, "docs/upload.md")).toBe(UPLOAD);
  await say(dir, ["section", "set", "docs/upload.md#", "Runs at night."]);
  expect(await data(dir, ["section", "get", "docs/upload.md#"])).toEqual({
    at: "docs/upload.md#",
    words: "Runs at night.",
  });
  await say(dir, ["section", "delete", name]);
  expect(await say(dir, ["section", "get", name])).toBe("");
  expect(at(dir, "docs/upload.md")).not.toContain("## Send it");
});

test("how the docs stand, whatever changed: what can't be reached, what names nothing, what two changes write", async () => {
  const dir = made();
  expect(await say(dir, ["health"])).toBe(
    t(
      "3 tree docs, 9 nodes, 1 code reference in 1 file.",
      "docs/index.md reaches 3 of them.",
      "Every doc can be reached, and every reference holds.",
      ""
    )
  );
  fx.commit(dir, {
    "docs/alone.md": t(
      "# Alone",
      "",
      "```tree",
      "A",
      "└── b → x.ts#c",
      "```",
      ""
    ),
  });
  for (const name of ["wt/one", "wt/two"]) {
    fx.branch(dir, name, { "docs/wait.md": WAIT.replace("Give up", name) });
  }
  const said = await say(dir, ["health"]);
  expect(said).toContain("treefy node set:\n- docs/alone.md\n");
  expect(said).toContain("- docs/alone.md › b: x.ts#c: no such file\n");
  expect(said).toContain("- docs/wait.md: branch:wt/one, branch:wt/two\n");
  expect(await data(dir, ["health"])).toMatchObject({
    docs: 4,
    unreachable: ["docs/alone.md"],
    broken: [{ kind: "stale", ref: "x.ts#c" }],
  });
  // Of the docs in the folder as it is: neither a branch's alone, nor one moved and not committed yet, counted twice
  fx.git(dir, "checkout", "-q", "wt/one");
  fx.commit(dir, { "docs/new.md": WAIT });
  fx.git(dir, "checkout", "-q", "main");
  expect((await data(dir, ["health"])).docs).toBe(4);
  await say(dir, ["doc", "move", "docs/alone.md", "docs/far.md"]);
  expect(await data(dir, ["health"])).toMatchObject({
    docs: 4,
    unreachable: ["docs/far.md"],
  });
  expect(await say(fx.repo({ "a.ts": "a\n" }), ["health"])).toContain(
    "No root tree"
  );
});
