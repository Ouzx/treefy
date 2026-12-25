import { execFile } from "node:child_process";
import { promisify } from "node:util";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { prereview, saveTour, tour } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { data, PRE, say, TOUR, workspace } from "../shared/workspace";

const ENTRY = "branch:wt/send";
const walked = async () => {
  const made = workspace();
  await say(made.wt, ["tour", "set"], TOUR);
  return {
    ...made,
    titles: () => tour(made.store, ENTRY)!.steps.map((s) => s.title),
  };
};

describe("one step of a tour", () => {
  test("read by its title or number, as the Markdown set takes; changed alone, the others as they were", async () => {
    const { wt, store } = await walked();
    const before = tour(store, ENTRY)!;
    const step = await say(wt, ["tour", "get", "A line to check"]);
    expect(step).toBe(
      "## A line to check\ncode: lib/src/job.ts:2\n\nThe guard.\n"
    );
    expect(await say(wt, ["tour", "get", "3"])).toBe(step);
    expect(
      await say(
        wt,
        ["tour", "set", "3"],
        step.replace("The guard.", "One is still a batch.")
      )
    ).toBe(
      `Saved the tour for ${ENTRY}, now 3 steps: 1. The job's flow, 2. Where it hangs, 3. A line to check.\n`
    );
    const after = tour(store, ENTRY)!;
    expect(after.steps[2]!.text).toBe("One is still a batch.");
    expect(after.steps.slice(0, 2)).toEqual(before.steps.slice(0, 2));
    // Its whole is what set takes back too
    await say(wt, ["tour", "set"], await say(wt, ["tour"]));
    expect(tour(store, ENTRY)!.steps).toEqual(after.steps);
  });

  test("added at its end or beside one, moved, deleted; the whole deleted", async () => {
    const { wt, store, titles } = await walked();
    await say(wt, ["tour", "add"], "## Last\n\nThe end.\n");
    await say(
      wt,
      ["tour", "add", "--before", "The job's flow"],
      "## First\nat: docs/job.md#send it\n\nStart here.\n"
    );
    expect(tour(store, ENTRY)!.steps[0]!.at).toEqual({
      doc: "lib/docs/job.md",
      node: "send it",
    });
    await say(wt, ["tour", "move", "Last", "--after", "First"]);
    await say(wt, ["tour", "delete", "Where it hangs"]);
    expect(titles()).toEqual([
      "First",
      "Last",
      "The job's flow",
      "A line to check",
    ]);
    expect(await say(wt, ["tour", "delete"])).toBe(
      `Deleted the tour for ${ENTRY}.\n`
    );
    expect(tour(store, ENTRY)).toBeUndefined();
    await expect(say(wt, ["tour", "delete"])).rejects.toThrow(
      "write one with treefy tour set"
    );
  });

  test("two agents adding steps at once, each of its own repo: none is lost", async () => {
    const { wt, titles } = await walked();
    const names = Array.from({ length: 6 }, (_, i) => `Step ${i}`);
    await Promise.all(
      names.map((n) =>
        promisify(execFile)("bun", [CLI, "tour", "add", `## ${n}\n\nWords.`], {
          cwd: wt,
        })
      )
    );
    expect(titles().slice(3).sort()).toEqual(names);
  });

  test("only the step given is checked: another that names nothing now is said, and stops nothing", async () => {
    const { wt, store, titles } = await walked();
    const now = tour(store, ENTRY)!;
    saveTour(store, {
      ...now,
      steps: [{ title: "Gone", at: { file: "lib/gone.ts" }, text: "" }],
    });
    expect(await say(wt, ["tour", "add"], "## New\n\nWords.\n")).toContain(
      "Steps that name nothing now, to set right:\n- step 1 (Gone): code: no file lib/gone.ts"
    );
    for (const [md, why] of [
      ["## Bad\ncode: nope.ts\n", "no file nope.ts"],
      ["Words, then\n\n## A step\n", 'a step starts with "## <title>"'],
    ]) {
      await expect(say(wt, ["tour", "add"], md)).rejects.toThrow(why);
    }
    await expect(
      say(wt, ["tour", "set", "New"], "## A\n\n## B\n")
    ).rejects.toThrow("2 steps given: give one");
    await expect(say(wt, ["tour", "get", "Nope"])).rejects.toThrow(
      'no step "Nope": they are 1. Gone, 2. New'
    );
    expect(titles()).toEqual(["Gone", "New"]);
    await say(wt, ["tour", "delete", "1"]);
    await expect(say(wt, ["tour", "delete", "1"])).rejects.toThrow(
      "the last step stays"
    );
  });

  test("a place by a node's whole name, as treefy nodes lists it: saved by its label, refused when that is another node's first", async () => {
    const { wt, store } = await walked();
    await say(wt, ["node", "add", "docs/job.md#send it", "Failed"]);
    await say(wt, ["node", "add", "docs/job.md#", "Later\n└── Failed"]);
    await say(wt, ["node", "add", "docs/job.md#Later", "Twice"]);
    fx.commit(wt, {}, "later");
    const add = (at: string) =>
      say(wt, ["tour", "add", `## At ${at}\nat: docs/job.md#${at}\n\nWords.`]);
    await add("Later › Twice");
    await add("send it › Failed");
    expect(
      tour(store, ENTRY)!
        .steps.slice(3)
        .map((x) => x.at.node)
    ).toEqual(["Twice", "Failed"]);
    await expect(add("Later › Failed")).rejects.toThrow(
      "at: a place is found by its node's label, and \"Failed\" is another node's first: name this one apart, with treefy node set --label"
    );
    await expect(add("Later › Nope")).rejects.toThrow(
      'at: no node "Later › Nope" in lib/docs/job.md'
    );
    expect(
      await say(wt, ["note", "add", "x", "--at", "docs/job.md#Later › Twice"])
    ).toContain("at lib/docs/job.md › Twice");
  });

  test("a pre-review's the same, each step with its call", async () => {
    const { wt, store } = workspace();
    await say(wt, ["prereview", "set"], PRE);
    await say(
      wt,
      ["prereview", "set", "The guard"],
      "## ✓ The guard\nat: docs/job.md#send it\n\nFixed.\n"
    );
    expect(prereview(store, ENTRY)!.steps[0]).toMatchObject({
      call: "✓",
      text: "Fixed.",
    });
    await expect(
      say(wt, ["prereview", "add"], "## No call\ncode: src/job.ts\n")
    ).rejects.toThrow("no ✓, ? or ✗ before its title");
    expect(await data(wt, ["prereview", "get", "2"])).toMatchObject({
      call: "?",
      title: "The return",
    });
  });
});

test("another change's tour, by --of or by its word", async () => {
  const { ws, wt } = await walked();
  const own = await say(wt, ["tour"]);
  expect(await say(ws, ["tour", "wt/send"])).toBe(own);
  expect(await say(ws, ["tour", "get", "--of", "wt/send"])).toBe(own);
  await say(ws, ["tour", "delete", "2", "--of", "wt/send"]);
  expect((await data(wt, ["tour"])).steps).toHaveLength(2);
});

test("a review message read as data, and deleted", async () => {
  const { wt } = workspace();
  await say(wt, ["message", "set", "Read the guard first."]);
  expect(await data(wt, ["message"])).toMatchObject({
    entry: ENTRY,
    text: "Read the guard first.",
  });
  expect(await say(wt, ["message", "get"])).toBe("Read the guard first.\n");
  await say(wt, ["message", "delete"]);
  await expect(say(wt, ["message"])).rejects.toThrow("no review message");
});

test("a doubt read, its words or place changed, and deleted", async () => {
  const { wt } = workspace();
  const { id } = await data(wt, ["doubt", "add", "src/job.ts:2", "One?"]);
  await say(wt, ["doubt", "set", id, "-"], "Is a batch of one fine?\n");
  expect(await data(wt, ["doubt", "get", id])).toMatchObject({
    why: "Is a batch of one fine?",
    lines: [2, 2],
  });
  await say(wt, ["doubt", "set", id, "--at", "src/job.ts:1-2"]);
  expect(await data(wt, ["doubts"])).toMatchObject([
    { id, why: "Is a batch of one fine?", lines: [1, 2] },
  ]);
  expect(await say(wt, ["doubt", "delete", id])).toBe(
    `Dropped the doubt ${id}.\n`
  );
  expect(await say(wt, ["doubts"])).toBe(`No doubts in ${ENTRY}.\n`);
  await expect(say(wt, ["doubt", "set", id, "x"])).rejects.toThrow(
    "treefy doubts lists the change's"
  );
});

test("a branch's line in the merge order and the linked repos, as data; the line deleted", async () => {
  const { ws, wt } = workspace();
  await say(wt, ["task", "set", "--says", "Empty batches stay."]);
  expect(await data(wt, ["task"])).toEqual({
    branch: "wt/send",
    branches: [{ branch: "wt/send", repos: ["lib"] }],
    says: "Empty batches stay.",
    after: [],
    repos: [],
  });
  expect(await say(wt, ["task", "delete"])).toContain("It says nothing yet");
  await expect(say(wt, ["task", "delete"])).rejects.toThrow("nothing is said");
  await say(wt, ["link", "add", "lib", `${ws}/lib`]);
  expect(await data(wt, ["link"])).toEqual({ lib: `${ws}/lib` });
  await say(wt, ["link", "delete", "lib"]);
  expect(await data(wt, ["link"])).toEqual({});
  expect(await data(wt, ["clean"])).toEqual([]);
});

test("a name of code: where it's defined, and each line that uses it; as a change leaves it too", async () => {
  const dir = fx.repo({
    "a.ts": "export function send() {\n  return 1;\n}\n",
    "a.md": "How to send\n",
    "b.ts": 'import { send } from "./a";\nsend();\n',
  });
  fx.branch(dir, "wt/x", { "c.ts": "send();\n" });
  expect(await say(dir, ["symbol", "send"])).toBe(
    t(
      "defined a.ts:1-3",
      'used b.ts:1: import { send } from "./a";',
      "used b.ts:2: send();",
      ""
    )
  );
  const there = await data(dir, ["symbol", "send", "--of", "wt/x"]);
  expect(there.definitions[0]).toMatchObject({ path: "a.ts", lines: [1, 3] });
  expect(there.uses.map((u: { path: string }) => u.path)).toContain("c.ts");
  expect(await say(dir, ["symbol", "nope"])).toBe(
    "Nothing here is called nope.\n"
  );
});
