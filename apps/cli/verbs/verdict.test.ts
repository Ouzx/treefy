import type { Review } from "@treefy/core";
import { revOf } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { activate, changeReviewed, saveNote } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { list, writes } from "../commands";
import { data, note, say, workspace } from "../shared/workspace";

const ENTRY = "branch:wt/send";
const AT = "2026-12-01T10:00:00.000Z";
const COUNT =
  "the count the app shows: a file counts once each change in it is checked.";

describe("what the reviewer said of a change", () => {
  test("nothing yet; then what they checked, when they looked and their verdict, and whether each holds since", async () => {
    const { ws, wt, store } = workspace();
    const none = await data(wt, ["verdict"]);
    expect(none).toEqual({
      entry: ENTRY,
      turn: "reviewer",
      why: "not reviewed yet",
      files: { done: 0, all: 1 },
      checks: [
        {
          mark: expect.stringMatching(/^c:lib\/src\/job\.ts:/),
          done: false,
          file: "lib/src/job.ts",
          lines: [1, 3],
          nodes: ["lib/docs/job.md#send it"],
        },
      ],
      answers: {},
    });
    expect(await say(wt, ["verdict"])).toBe(
      t(
        `No verdict yet on ${ENTRY}.`,
        "The reviewer's move: not reviewed yet.",
        "They haven't opened it.",
        `They reviewed 0 of 1 file, ${COUNT}`,
        "Not checked yet, 1 of 1 change:",
        "- lib/src/job.ts:1-3 (lib/docs/job.md#send it)",
        ""
      )
    );
    const rev = revOf((await data(ws, ["review", "wt/send"])) as Review);
    changeReviewed(store, "", {
      entry: ENTRY,
      mark: { [none.checks[0].mark]: { rev, at: AT } },
      seen: { rev, at: AT },
      verdict: { kind: "approved", rev, at: AT },
    });
    expect(await say(wt, ["verdict"])).toBe(
      t(
        `The reviewer approved ${ENTRY} at ${AT}.`,
        "Nobody's move: approved.",
        `They last looked at ${AT}.`,
        `They reviewed 1 of 1 file, ${COUNT}`,
        ""
      )
    );
    fx.commit(wt, { "src/job.ts": "export const send = 2;\n" });
    expect(await data(wt, ["verdict"])).toMatchObject({
      verdict: { kind: "approved", at: AT, holds: false },
      seen: { holds: false },
      turn: "reviewer",
      why: "new changes since they looked",
      checks: [{ done: false }],
    });
  });

  test("a node's words are a check of their own beside its code, so code checked alone never reads as all of it", async () => {
    const { wt, store } = workspace();
    await say(wt, ["section", "set", "docs/job.md#send it", "Only full ones."]);
    await say(wt, ["node", "add", "docs/job.md#", "stop"]);
    fx.commit(wt, {}, "say so");
    await say(wt, ["node", "set", "docs/job.md#stop", "stop → at night"]);
    const [code] = (await data(wt, ["verdict"])).checks;
    changeReviewed(store, "", {
      entry: ENTRY,
      mark: { [code.mark]: { rev: "", at: AT } },
    });
    expect(await say(wt, ["verdict"])).toContain(
      t(
        `They reviewed 1 of 2 files, ${COUNT}`,
        "Not checked yet, 2 of 3 changes:",
        "- lib/docs/job.md#send it, its words",
        "- lib/docs/job.md#stop, its words",
        ""
      )
    );
  });

  test("nodes whose chips alone changed are one thing to check, in the count and in words, and ready says how many", async () => {
    const { wt } = workspace();
    fx.git(wt, "checkout", "-q", "--detach");
    await say(wt, ["node", "add", "docs/job.md#", "From PAID\nThen LATE"]);
    fx.commit(wt, {}, "both");
    await say(wt, ["node", "set", "docs/job.md#From PAID", "From state#PAID"]);
    await say(wt, ["node", "set", "docs/job.md#Then LATE", "Then state#LATE"]);
    const { checks, files } = await data(wt, ["verdict"]);
    expect(checks).toMatchObject([
      {
        chips: true,
        nodes: [
          "lib/docs/job.md#From state#PAID",
          "lib/docs/job.md#Then state#LATE",
        ],
      },
    ]);
    expect(files).toEqual({ done: 0, all: 1 });
    expect(await say(wt, ["verdict"])).toContain(
      "Not checked yet, 1 of 1 change:\n- Chips alone, in 2 nodes, checked as one\n"
    );
    expect(await say(wt, ["ready"])).toContain(
      "Only chips changed in 2 nodes: one check for its reviewer\n"
    );
  });

  test("a must-fix open is the agent's move, in a session no longer shown too", async () => {
    const { ws, wt, store } = workspace();
    const rev = revOf((await data(ws, ["review", "wt/send"])) as Review);
    changeReviewed(store, "", { entry: ENTRY, seen: { rev, at: AT } });
    saveNote(store, note("n1", "s1", 1, { kind: "must-fix" }));
    for (const shown of ["s1", "s2"]) {
      activate(store, shown);
      expect(await data(wt, ["verdict"])).toMatchObject({
        state: "changes",
        turn: "agent",
        why: "1 must-fix open",
      });
    }
  });

  test("no command sets it: checks, a verdict and what they have seen are the reviewer's signature", () => {
    for (const words of [["set"], ["add"], ["delete"], ["--approve"]]) {
      expect(writes(["verdict", ...words])).toBe(false);
    }
    expect(list()).not.toMatch(/approve it|mark reviewed/);
  });
});
