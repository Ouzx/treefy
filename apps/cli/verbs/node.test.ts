import { existsSync, readFileSync } from "node:fs";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { describe, expect, test } from "vitest";

import { data, say } from "../shared/workspace";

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
      "Wrote docs/upload.md; the node had ① and 1 note line, which the new line left out.\ndocs/upload.md#Send it\n"
    );
    expect(at(dir, "docs/upload.md")).toContain("├── 1. Send it → sent\n");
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
