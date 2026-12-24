import { writeFileSync } from "node:fs";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { message, prereview, tour } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { ISO, run, workspace, TOUR, PRE } from "../shared/workspace";

describe("treefy notes and treefy tour", () => {
  test("treefy tour --write checks the tour against the review and saves it; treefy tour prints it back, to edit and write again", () => {
    const { ws, wt, store } = workspace();
    expect(run(["tour"], wt)).toEqual([
      1,
      "treefy: no tour for branch:wt/send: write one with treefy tour --write -, the tour on stdin, or --write <tour.md>\n",
    ]);
    const file = `${fx.scratch()}/tour.md`;
    writeFileSync(file, TOUR);
    expect(run(["tour", "--write", file], wt)).toEqual([0, ""]);
    const saved = tour(store, "branch:wt/send");
    expect(saved).toEqual({
      entry: "branch:wt/send",
      title: "Send only full batches",
      intro: "The job sent empty batches; now it doesn't.",
      steps: [
        {
          title: "The job's flow",
          at: {
            doc: "lib/docs/job.md",
            node: "send it",
            file: "lib/src/job.ts",
            symbol: "send",
          },
          text: t(
            "`send` returns early on an empty batch:",
            "",
            "```markdown",
            "## not a step: a fence holds it",
            "```"
          ),
        },
        {
          title: "Where it hangs",
          at: { doc: "docs/index.md", node: "uploads" },
          text: "The workspace's map: a path from the workspace's top is its own, before lib's that ends with it.",
        },
        {
          title: "A line to check",
          at: { file: "lib/src/job.ts", lines: [2, 2] },
          text: "The guard.",
        },
      ],
      written: expect.stringMatching(ISO),
    });

    // Printed with each path from the workspace's top, which reads back the same, here or at the top, where a word names the branch
    const printed = run(["tour"], wt);
    expect(printed).toEqual([
      0,
      TOUR.replace("docs/job.md ›", "lib/docs/job.md ›").replaceAll(
        "code: src/",
        "code: lib/src/"
      ),
    ]);
    writeFileSync(file, printed[1]);
    expect(run(["tour", "wt/send", "--write", file], ws)).toEqual([0, ""]);
    expect({ ...tour(store, "branch:wt/send"), written: "" }).toEqual({
      ...saved!,
      written: "",
    });
  });

  test("treefy tour --write lists every problem and saves nothing: no title, an unknown doc, node or path, an ambiguous path", () => {
    const { wt, store } = workspace();
    const file = `${fx.scratch()}/tour.md`;
    writeFileSync(
      file,
      t(
        "Words before the title.",
        "",
        "# Broken",
        "",
        "## Unknown doc",
        "at: docs/nope.md › send it",
        "",
        "## Unknown node",
        "at: docs/job.md › nope",
        "",
        "## Unknown path",
        "code: src/nope.ts",
        "",
        "## Ambiguous path",
        "code: job.ts",
        "",
        "## Two places",
        "at: docs/job.md › send it",
        "at: docs/job.md › send it",
        "",
        "## Lines backwards",
        "code: src/job.ts:3-1",
        ""
      )
    );
    expect(run(["tour", "--write", file], wt)).toEqual([
      1,
      t(
        "treefy: the tour has problems, so it isn't saved:",
        '- it starts with no "# <title>" line',
        "- step 1 (Unknown doc): at: no tree doc docs/nope.md in the review or the catalog",
        '- step 2 (Unknown node): at: no node "nope" in lib/docs/job.md',
        "- step 3 (Unknown path): code: no file src/nope.ts in the review or at its head",
        "- step 4 (Ambiguous path): code: job.ts could be lib/scripts/job.ts or lib/src/job.ts",
        "- step 5 (Two places): two at: lines",
        "- step 6 (Lines backwards): code: lines run first-last from 1, not 3-1",
        ""
      ),
    ]);
    expect(tour(store, "branch:wt/send")).toBeUndefined();
    writeFileSync(file, "No steps at all.\n");
    expect(run(["tour", "--write", file], wt)[1]).toBe(
      t(
        "treefy: the tour has problems, so it isn't saved:",
        '- it starts with no "# <title>" line',
        '- it has no steps: each starts with a "## <title>" line',
        ""
      )
    );
  });

  test("a commit is the one the checkout they run in has, a worktree's own HEAD; one the workspace doesn't have, a submodule's, is refused", () => {
    const dir = fx.repo({ "src/job.ts": "a\n" });
    const tree = `${fx.scratch()}/wt-x`;
    fx.git(dir, "worktree", "add", "-q", "-b", "wt/x", tree);
    const main = fx.git(dir, "rev-parse", "HEAD").trim();
    const head = fx.commit(tree, { "src/job.ts": "b\n" }, "b");
    const store = `${dir}/.git/treefy`;
    const walk = t("# B", "", "## The job", "code: src/job.ts", "", "b.", "");
    expect(run(["tour", "HEAD", "--write", "-"], tree, walk)).toEqual([0, ""]);
    expect(tour(store, `commit:${head}`)?.title).toBe("B");
    expect(
      run(["message", "commit:HEAD~1..HEAD", "--write", "-"], tree, "One.\n")
    ).toEqual([0, ""]);
    expect(message(store, `commit:${main}..${head}`)?.text).toBe("One.");
    expect(run(["ready", "HEAD"], tree)[1]).toContain(
      `Left in commit:${head}:`
    );
    // The submodule's HEAD is none of the workspace's, whose own HEAD it was taken for
    const { ws, wt } = workspace();
    expect(run(["message", "HEAD", "--write", "-"], wt, "One.\n")).toEqual([
      1,
      `treefy: HEAD here is a commit ${ws} doesn't have: name its branch\n`,
    ]);
  });

  test("treefy tour --write - and treefy prereview --write - read it on stdin, with no file to write first", () => {
    const { wt, store } = workspace();
    expect(run(["tour", "--write", "-"], wt, TOUR)).toEqual([0, ""]);
    expect(tour(store, "branch:wt/send")?.title).toBe("Send only full batches");
    expect(run(["prereview", "--write", "-"], wt, PRE)).toEqual([0, ""]);
    expect(prereview(store, "branch:wt/send")?.title).toBe(
      "Ready but for the guard"
    );
  });

  test("treefy prereview --write saves a pre-review, a tour whose every step judges its place ✓, ? or ✗; treefy prereview prints it back", () => {
    const { wt, store } = workspace();
    expect(run(["prereview"], wt)).toEqual([
      1,
      "treefy: no pre-review for branch:wt/send: write one with treefy prereview --write -, the pre-review on stdin, or --write <prereview.md>\n",
    ]);
    const file = `${fx.scratch()}/pre.md`;
    writeFileSync(file, PRE);
    expect(run(["prereview", "--write", file], wt)).toEqual([0, ""]);
    expect(prereview(store, "branch:wt/send")).toEqual({
      entry: "branch:wt/send",
      title: "Ready but for the guard",
      steps: [
        {
          title: "The guard",
          call: "✗",
          at: { doc: "lib/docs/job.md", node: "send it" },
          text: "A batch of one is still sent.",
        },
        {
          title: "The return",
          call: "?",
          at: { file: "lib/src/job.ts", symbol: "send" },
          text: "Callers read a count.",
        },
      ],
      written: expect.stringMatching(ISO),
    });
    expect(tour(store, "branch:wt/send")).toBeUndefined();
    expect(run(["prereview"], wt)).toEqual([
      0,
      PRE.replace("docs/job.md ›", "lib/docs/job.md ›").replace(
        "code: src/",
        "code: lib/src/"
      ),
    ]);
    writeFileSync(
      file,
      t(
        "# Two faults",
        "",
        "## The guard",
        "at: docs/job.md › send it",
        "",
        "## ✓ All of it",
        "",
        "Fine.",
        ""
      )
    );
    expect(run(["prereview", "--write", file], wt)).toEqual([
      1,
      t(
        "treefy: the pre-review has problems, so it isn't saved:",
        "- step 1 (The guard): no ✓, ? or ✗ before its title",
        "- step 2 (All of it): no at: or code: line for the place it judges",
        ""
      ),
    ]);
  });
});
