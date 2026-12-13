import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

import type { Tour, TourStep } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import {
  prereview,
  saveNote,
  savePrereview,
  saveTour,
  tour,
} from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { run, workspace, note, TOUR, PRE } from "../shared/workspace";

describe("treefy notes and treefy tour", () => {
  /** gh, faked: a repo's PR for wt/send is what <bin>/<its folder>.json holds, none without it; and treefy ready, run with it from `cwd`. */
  const faked = (cwd: string) => {
    const bin = fx.scratch();
    writeFileSync(
      `${bin}/gh`,
      `#!/bin/sh\n[ "$*" = "pr view wt/send --json baseRefName,body,state" ] && cat "${bin}/$(basename "$(pwd -P)").json" 2>/dev/null || exit 1\n`,
      { mode: 0o755 }
    );
    const ready = (words: string[] = [], at = cwd) => {
      const done = spawnSync("bun", [`${CLI}`, "ready", ...words], {
        cwd: at,
        encoding: "utf-8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      });
      return [done.status, done.stdout + done.stderr];
    };
    return { bin, ready };
  };

  test("treefy ready lists at once what's left before a change is ready to merge: open flags, its PR body's flows, its tour and pre-review, their ✗ calls and its open notes; a worktree named by its path reads as treefy run in it", () => {
    const { ws, wt, store } = workspace();
    // A script no node names: a flag
    fx.commit(wt, { "scripts/job.ts": "send([1])\n" }, "send one");
    const { bin, ready } = faked(wt);
    const pr = `${bin}/lib.json`;
    const FLAG = "scripts/job.ts: 1 hunk no node explains";
    const flagged = [
      '- 1 open flag: fix what each points at, or answer it in the PR body as "- <flag> → <answer>"',
      `  - ${FLAG}`,
    ];
    const NONE = [
      "- No tour: write one with treefy tour --write <tour.md>",
      "- No pre-review: have a fresh agent write one with treefy prereview --write <prereview.md>",
    ];
    expect(ready()).toEqual([
      1,
      t("Left in branch:wt/send:", ...flagged, ...NONE, ""),
    ]);
    // Named by its path, from lib's own checkout, the worktree reads as treefy run in it: its branch, which has commits of its own;
    // worktree:<path> still names its uncommitted changes, none here
    const PATH = "../worktrees/wt-lib-send";
    expect(ready([PATH], `${ws}/lib`)).toEqual(ready());
    expect(ready([`worktree:${wt}`])).toEqual([
      1,
      t(`Left in worktree:${wt}:`, ...NONE, ""),
    ]);

    const file = `${fx.scratch()}/tour.md`;
    writeFileSync(file, TOUR);
    run(["tour", "--write", file, PATH], `${ws}/lib`);
    writeFileSync(file, PRE);
    run(["prereview", "--write", file], wt);
    saveNote(
      store,
      note("n-open", "s1", 1, { text: "Log the skipped batch.\n\nOnce." })
    );
    saveNote(
      store,
      note("n-done", "s1", 2, { resolved: "2026-11-25T11:00:00.000Z" })
    );
    saveNote(store, note("n-other", "s2", 3, { entry: "branch:main" }));
    const NOTED = [
      '- 1 open note on it: act on each, then treefy notes --resolve <id> --reply "<what you did>"',
      "  - n-open: Log the skipped batch.",
    ];
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        ...flagged,
        "- 1 place the pre-review calls ✗: fix each and pre-review again, or say why in the PR body",
        "  - The guard (lib/docs/job.md › send it)",
        ...NOTED,
        ""
      ),
    ]);

    // A commit after them: both are older than the change, and the old pre-review's calls no longer count
    const before = (x: Tour): Tour => ({
      ...x,
      written: "2000-01-01T00:00:00.000Z",
    });
    saveTour(store, before(tour(store, "branch:wt/send")!));
    savePrereview(store, before(prereview(store, "branch:wt/send")!));
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        ...flagged,
        "- The tour is older than the change's last commit: check it still holds, then write it again with treefy tour --write <tour.md>",
        "- The pre-review is older than the change's last commit: have a fresh agent pre-review it again",
        ...NOTED,
        ""
      ),
    ]);

    // Its PR answers the flag, but its flows are out of date; then the body as treefy review --body writes it now
    const body = run(["review", "--body"], wt)[1].replace(
      `- ${FLAG}`,
      `- ${FLAG} → the script only calls it`
    );
    const opened = (text: string, base = "main") =>
      writeFileSync(
        pr,
        JSON.stringify({ baseRefName: base, body: text, state: "OPEN" })
      );
    opened(body.replace("send it", "send"));
    writeFileSync(file, TOUR);
    run(["tour", "--write", file], wt);
    writeFileSync(
      file,
      t("# Fine", "", "## ✓ The guard", "at: docs/job.md › send it", "")
    );
    run(["prereview", "--write", file], wt);
    run(["notes", "--resolve", "n-open"], wt);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The PR body's flows are out of date: write it again with treefy review --body, keep the answers that still hold, then gh pr edit",
        ""
      ),
    ]);
    opened(body.replaceAll("\n", "\r\n"));
    const NOTHING = [
      0,
      "Nothing left in branch:wt/send: no open flag, its tour and pre-review current, no open note.\n",
    ];
    expect(ready()).toEqual(NOTHING);
    // One tour and one pre-review cover the branch in every repo of the workspace: written by another repo's agent with no step in lib,
    // they miss lib's part
    const [whole, judged] = [
      tour(store, "branch:wt/send")!,
      prereview(store, "branch:wt/send")!,
    ];
    const map = { doc: "docs/index.md", node: "uploads" };
    saveTour(store, {
      ...whole,
      steps: [{ title: "The map", at: map, text: "" }],
    });
    savePrereview(store, {
      ...judged,
      steps: [{ title: "The map", at: map, text: "", call: "✓" }],
    });
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The tour has no step in lib: one tour covers the whole change, so print it with treefy tour, add steps there, and write it again",
        "- The pre-review has no step in lib: one covers the whole change, so have a fresh agent add its calls there",
        ""
      ),
    ]);
    saveTour(store, whole);
    savePrereview(store, judged);
    // A PR stacked on another branch is read since that branch, as treefy check reads its body: here only the script, no flow. Since
    // origin's, which GitHub compares against: the local one is behind
    fx.git(wt, "branch", "wt/base", "HEAD~2");
    fx.git(wt, "update-ref", "refs/remotes/origin/wt/base", "HEAD~1");
    const answers = t(
      "## Flags",
      "",
      `- ${FLAG} → the script only calls it`,
      ""
    );
    opened(answers, "wt/base");
    expect(ready()).toEqual(NOTHING);
    // Its remedy names the PR's base, so the body it writes is the one ready compares
    fx.git(wt, "branch", "wt/old", "main");
    fx.git(wt, "update-ref", "refs/remotes/origin/wt/old", "main");
    opened(answers, "wt/old");
    expect(ready()[1]).toContain(
      "write it again with treefy review --body commit:origin/wt/old..wt/send, keep"
    );
    opened(answers);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The PR body's flows are out of date: write it again with treefy review --body, keep the answers that still hold, then gh pr edit",
        ""
      ),
    ]);
    // A closed PR answers nothing
    writeFileSync(pr, JSON.stringify({ body, state: "CLOSED" }));
    expect(ready()).toEqual([1, t("Left in branch:wt/send:", ...flagged, "")]);
  });

  test("treefy ready covers the whole change: every repo its branch is in, each one's flags answered by that repo's own PR, one tour and one pre-review with a step in each", () => {
    const { ws, wt, store } = workspace();
    // app, a second repo of the workspace, on the same branch: a file no node explains
    fx.git(
      ws,
      "submodule",
      "add",
      "-q",
      fx.repo({ "src/app.ts": "run()\n" }),
      "app"
    );
    fx.commit(ws, {}, "add app");
    fx.git(`${ws}/app`, "checkout", "-qb", "wt/send");
    fx.commit(`${ws}/app`, { "src/app.ts": "run(1)\n" }, "run one");
    const { bin, ready } = faked(wt);
    const APP = "src/app.ts: 1 hunk no node explains";
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        '- 1 open flag in app: fix what each points at, or answer it in the PR body as "- <flag> → <answer>"',
        `  - ${APP}`,
        "- No tour: write one with treefy tour --write <tour.md>",
        "- No pre-review: have a fresh agent write one with treefy prereview --write <prereview.md>",
        ""
      ),
    ]);
    // From the workspace's top, by the branch's name: the same change
    expect(ready(["wt/send"], ws)).toEqual(ready());

    // app's own PR answers its flag; a tour and a pre-review with a step in lib only miss app
    writeFileSync(
      `${bin}/app.json`,
      JSON.stringify({
        baseRefName: "main",
        body: `- ${APP} → a call only`,
        state: "OPEN",
      })
    );
    const lib = {
      title: "Send",
      at: { doc: "lib/docs/job.md", node: "send it" },
      text: "",
    };
    const app = { title: "Run", at: { file: "app/src/app.ts" }, text: "" };
    const both = (steps: TourStep[]) => {
      const written = new Date().toISOString();
      saveTour(store, {
        entry: "branch:wt/send",
        title: "Send",
        steps,
        written,
      });
      savePrereview(store, {
        entry: "branch:wt/send",
        title: "Send",
        steps: steps.map((s) => ({ ...s, call: "✓" as const })),
        written,
      });
    };
    both([lib]);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The tour has no step in app: one tour covers the whole change, so print it with treefy tour, add steps there, and write it again",
        "- The pre-review has no step in app: one covers the whole change, so have a fresh agent add its calls there",
        ""
      ),
    ]);
    both([lib, app]);
    expect(ready()).toEqual([
      0,
      "Nothing left in branch:wt/send: no open flag, its tour and pre-review current, no open note.\n",
    ]);
  });
});
