import { spawnSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import type { Tour, TourStep } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import {
  card,
  prereview,
  saveCard,
  saveNote,
  savePrereview,
  saveTour,
  tour,
} from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { run, workspace, note, TOUR, PRE } from "../shared/workspace";

/** A complete card, openly not proven. */
const CARD = t(
  "# Send only full batches",
  "## What it does",
  "An empty batch is no longer sent.",
  "## Does it work",
  "- not proven: The upload itself, there is no server here",
  "## Needs you",
  "Nothing.",
  "## Merge order",
  "Any order."
);

describe("treefy ready reads the card (ADR-132)", () => {
  const left = (wt: string) => run(["ready"], wt)[1];
  const save = (wt: string, works: string, more = "") =>
    run(
      ["card", "--write", "-"],
      wt,
      `${CARD.replace(/- not proven: .*/, works)}\n${more}`
    );

  test("a proven line names a command that passed on this code; what only the agent says, and what failed or ran on older code, is left to do", () => {
    const { wt } = workspace();
    save(wt, "- proven: I tried it by hand");
    expect(left(wt)).toContain(
      "- Nothing on the card is backed by a run: keep one with treefy proof -- <command> and end its line with it in backticks, or say openly what is not proven"
    );
    save(wt, "- proven: It reads: `test -f src/job.ts`");
    const ask =
      '- 1 proven line on the card with no passing run on this code: run each command with treefy proof -- <command>, or say "not proven"\n  - It reads: `test -f src/job.ts`: ';
    expect(left(wt)).toContain(`${ask}never run with treefy proof`);
    run(["proof", "--", "test", "-f", "src/job.ts"], wt);
    expect(left(wt)).not.toContain("proven line");
    fx.commit(wt, { "src/job.ts": "export const a = 1\n" }, "again");
    expect(left(wt)).toContain(`${ask}ran on code that has changed since`);
    fx.commit(wt, { "src/job.ts": null }, "gone");
    run(["proof", "--", "test", "-f", "src/job.ts"], wt);
    expect(left(wt)).toContain(`${ask}failed, exit 1`);
  });

  test("a deep change wants both reviews on its card: a lot of code, or must-read code", () => {
    const { wt } = workspace();
    save(wt, "- not proven: nothing yet");
    expect(left(wt)).not.toContain("Deep,");
    fx.commit(
      wt,
      {
        "src/big.ts": Array.from(
          { length: 401 },
          (_, i) => `export const a${i} = ${i}\n`
        ).join(""),
      },
      "a lot"
    );
    save(wt, "- not proven: nothing yet");
    expect(left(wt)).toContain(
      "- Deep, without both reviews (403 lines of code to read): have two fresh reviews of it"
    );
    save(
      wt,
      "- not proven: nothing yet",
      "## Reviews\n- regular: 2 found, 2 fixed\n- security and speed: 0 found, 0 fixed\n"
    );
    expect(left(wt)).not.toContain("Deep,");
  });
});

describe("treefy notes and treefy tour", () => {
  /** gh, faked: a repo's PR for wt/send is what <bin>/<its folder>.json holds, none without it; and the CLI and treefy ready, run with it from `cwd`. */
  const faked = (cwd: string) => {
    const bin = fx.scratch();
    writeFileSync(
      `${bin}/gh`,
      `#!/bin/sh\n[ "$*" = "pr view wt/send --json baseRefName,body,comments,state,url" ] && cat "${bin}/$(basename "$(pwd -P)").json" 2>/dev/null || exit 1\n`,
      { mode: 0o755 }
    );
    const cli = (words: string[], at = cwd) => {
      const done = spawnSync("bun", [`${CLI}`, ...words], {
        cwd: at,
        encoding: "utf-8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      });
      return [done.status, done.stdout + done.stderr];
    };
    const ready = (words: string[] = [], at = cwd) =>
      cli(["ready", ...words], at);
    return { bin, cli, ready };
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
    // Once its PR answers it: said apart from what's left, with the agent's reason
    const EXCUSED = [
      "Needs no node: 1 file excused by its agent:",
      "  - lib/scripts/job.ts → the script only calls it",
    ];
    const NONE = [
      "- No tour: write one with treefy tour --write <tour.md>",
      "- No pre-review: have a fresh agent write one with treefy prereview --write <prereview.md>",
      "- No task card: write one with treefy card --write <card.md>, the four things the reviewer reads first",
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
    run(["card", "--write", "-"], wt, CARD);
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
    saveCard(store, {
      ...card(store, "branch:wt/send")!,
      written: "2000-01-01T00:00:00.000Z",
    });
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        ...flagged,
        "- The tour is older than the change's last commit: check it still holds, then write it again with treefy tour --write <tour.md>",
        "- The pre-review is older than the change's last commit: have a fresh agent pre-review it again",
        "- The task card is older than the change's last commit: check it still holds, then write it again with treefy card --write <card.md>",
        ...NOTED,
        ""
      ),
    ]);

    // Its PR answers the flag, but its flows are out of date; then the body as treefy review --body writes it now
    const body = run(["review", "--body"], wt)[1].replace(
      `- ${FLAG}`,
      `- ${FLAG} → the script only calls it`
    );
    const opened = (text: string, base = "main", comments: string[] = []) =>
      writeFileSync(
        pr,
        JSON.stringify({
          baseRefName: base,
          body: text,
          comments: comments.map((x) => ({ body: x })),
          state: "OPEN",
          url: "https://github.com/o/lib/pull/1",
        })
      );
    opened(body.replace("send it", "send"));
    writeFileSync(file, TOUR);
    run(["tour", "--write", file], wt);
    writeFileSync(
      file,
      t("# Fine", "", "## ✓ The guard", "at: docs/job.md › send it", "")
    );
    run(["prereview", "--write", file], wt);
    run(["card", "--write", "-"], wt, CARD);
    run(["notes", "--resolve", "n-open"], wt);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The PR's flows are out of date: write its body again with treefy review --body, keep the answers that still hold, then gh pr edit; and the comments they continue in, from treefy review --comments <folder>",
        ...EXCUSED,
        ""
      ),
    ]);
    opened(body.replaceAll("\n", "\r\n"));
    const NOTHING = [
      0,
      t(
        "Nothing left in branch:wt/send: no open flag, its card, tour and pre-review current, no open note.",
        ...EXCUSED,
        ""
      ),
    ];
    expect(ready()).toEqual(NOTHING);
    // Flows past a body's room continue in comments headed Flow, continued (ADR-128): each doc shown whole in the body or one of
    // them counts; a comment headed otherwise doesn't
    const [at, end] = [body.indexOf("### "), body.indexOf("## Flags")];
    const shown = body.slice(at, end);
    const rest = body.slice(0, at) + body.slice(end);
    opened(rest, "main", [
      "Looks good",
      `## Flow, continued (1/1)\r\n\r\n${shown}`,
    ]);
    expect(ready()).toEqual(NOTHING);
    opened(rest, "main", [`Older notes\n\n${shown}`]);
    expect(ready()[1]).toContain("- The PR's flows are out of date");
    opened(body);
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
        ...EXCUSED,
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
      "write its body again with treefy review --body commit:origin/wt/old..wt/send, keep"
    );
    opened(answers);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The PR's flows are out of date: write its body again with treefy review --body, keep the answers that still hold, then gh pr edit; and the comments they continue in, from treefy review --comments <folder>",
        ...EXCUSED,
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
    const { bin, cli, ready } = faked(wt);
    const APP = "src/app.ts: 1 hunk no node explains";
    const EXCUSED = [
      "Needs no node: 1 file excused by its agent:",
      "  - app/src/app.ts → a call only",
    ];
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        '- 1 open flag in app: fix what each points at, or answer it in the PR body as "- <flag> → <answer>"',
        `  - ${APP}`,
        "- No tour: write one with treefy tour --write <tour.md>",
        "- No pre-review: have a fresh agent write one with treefy prereview --write <prereview.md>",
        "- No task card: write one with treefy card --write <card.md>, the four things the reviewer reads first",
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
        comments: [],
        state: "OPEN",
        url: "https://github.com/o/app/pull/2",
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
    run(["card", "--write", "-"], wt, CARD);
    both([lib]);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The tour has no step in app: one tour covers the whole change, so print it with treefy tour, add steps there, and write it again",
        "- The pre-review has no step in app: one covers the whole change, so have a fresh agent add its calls there",
        ...EXCUSED,
        ""
      ),
    ]);
    both([lib, app]);
    const NOTHING: [number, string] = [
      0,
      t(
        "Nothing left in branch:wt/send: no open flag, its card, tour and pre-review current, no open note.",
        ...EXCUSED,
        ""
      ),
    ];
    expect(ready()).toEqual(NOTHING);

    // The workspace on the branch too: its own PR answers the whole change's flags, and shows the flows no other PR of the branch
    // does (ADR-128): lib's, which has no PR, linking app's in place of its flows
    fx.git(ws, "checkout", "-qb", "wt/send");
    fx.commit(ws, { "notes.txt": "x\n" }, "a note");
    run(["card", "--write", "-"], wt, CARD);
    both([lib, app, { title: "Note", at: { file: "notes.txt" }, text: "" }]);
    const home = `${bin}/${basename(realpathSync(ws))}.json`;
    const said = (text: string) =>
      writeFileSync(
        home,
        JSON.stringify({
          baseRefName: "main",
          body: text,
          comments: [],
          state: "OPEN",
          url: "https://github.com/o/ws/pull/3",
        })
      );
    const whole = (cli(["review", "--body", "wt/send"], ws)[1] as string)
      .replace(`- app/${APP}`, `- app/${APP} → a call only`)
      .replace(/^(- notes\.txt: .*)$/m, "$1 → a note");
    expect(whole).toContain(
      "## Flow\n\n- app: its flows are in its own PR, https://github.com/o/app/pull/2\n\n### lib/docs/job.md"
    );
    said(whole);
    // The workspace's pointer to a repo needs no node by rule, counted by kind; its note's flag, its agent's word
    const SPARE = [
      "Needs no node: 1 submodule, by rule; 2 files excused by its agent:",
      "  - notes.txt → a note",
      ...EXCUSED.slice(1),
    ];
    const DONE = [0, t(NOTHING[1].split("\n")[0]!, ...SPARE, "")];
    expect(ready()).toEqual(DONE);
    // With no PR of its own, the workspace lists only what no PR answers: app's flag is answered in app's
    writeFileSync(home, JSON.stringify({ state: "CLOSED" }));
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        `- 1 open flag in ${basename(ws)}: fix what each points at, or answer it in the PR body as "- <flag> → <answer>"`,
        "  - notes.txt: 1 hunk no node explains",
        "Needs no node: 1 submodule, by rule; 1 file excused by its agent:",
        ...EXCUSED.slice(1),
        ""
      ),
    ]);
    const without = whole.replace(
      /### lib\/docs\/job\.md[^]*?(?=## Flags)/,
      ""
    );
    said(without);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        `- The PR's flows in ${basename(ws)} are out of date: write its body again with treefy review --body, keep the answers that still hold, then gh pr edit; and the comments they continue in, from treefy review --comments <folder>`,
        ...SPARE,
        ""
      ),
    ]);
    // Once lib's own PR shows its flows, the workspace's needn't
    writeFileSync(
      `${bin}/lib.json`,
      JSON.stringify({
        baseRefName: "main",
        body: cli(["review", "--body"])[1],
        comments: [],
        state: "OPEN",
        url: "https://github.com/o/lib/pull/1",
      })
    );
    expect(ready()).toEqual(DONE);
    expect(cli(["review", "--body", "wt/send"], ws)[1]).not.toContain(
      "### lib/docs/job.md"
    );
  });
});
