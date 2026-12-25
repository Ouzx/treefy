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

describe("what the reviewer said of a change", () => {
  test("nothing yet; then what they checked, when they looked and their verdict, and whether each holds since", async () => {
    const { ws, wt, store } = workspace();
    const none = await data(wt, ["verdict"]);
    expect(none).toEqual({
      entry: ENTRY,
      turn: "reviewer",
      why: "not reviewed yet",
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
        "They checked 0 of 1 change; not yet:",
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
        "They checked 1 of 1 change.",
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

  test("a must-fix open is the agent's move", async () => {
    const { ws, wt, store } = workspace();
    const rev = revOf((await data(ws, ["review", "wt/send"])) as Review);
    changeReviewed(store, "", { entry: ENTRY, seen: { rev, at: AT } });
    saveNote(store, note("n1", "s1", 1, { kind: "must-fix" }));
    activate(store, "s1");
    expect(await data(wt, ["verdict"])).toMatchObject({
      state: "changes",
      turn: "agent",
      why: "1 must-fix open",
    });
  });

  test("no command sets it: checks, a verdict and what they have seen are the reviewer's signature", () => {
    for (const words of [["set"], ["add"], ["delete"], ["--approve"]]) {
      expect(writes(["verdict", ...words])).toBe(false);
    }
    expect(list()).not.toMatch(/approve it|mark reviewed/);
  });
});
