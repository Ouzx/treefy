import { message } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { ISO, run, workspace } from "../shared/workspace";

describe("treefy message: the review message an agent saves for its reviewer (round 17)", () => {
  test("--write - saves it from stdin for the change, kept as written; treefy message prints it back; a word names the change", () => {
    const { ws, wt, store } = workspace();
    expect(run(["message"], wt)).toEqual([
      1,
      "treefy: no review message for branch:wt/send: write one with treefy message --write -, the message on stdin, or --write <message.md>\n",
    ]);
    const text =
      "Read **the job's guard** first: an empty batch now stops there.\n\nThe rest only follows from it.\n";
    expect(run(["message", "--write", "-"], wt, text)).toEqual([0, ""]);
    expect(message(store, "branch:wt/send")).toEqual({
      entry: "branch:wt/send",
      text: text.trim(),
      written: expect.stringMatching(ISO),
    });
    expect(run(["message"], wt)).toEqual([0, `${text.trim()}\n`]);
    expect(run(["message", "wt/send"], ws)).toEqual([0, `${text.trim()}\n`]);
  });

  test("an empty message is refused, and nothing saved", () => {
    const { wt, store } = workspace();
    expect(run(["message", "--write", "-"], wt, " \n\n ")).toEqual([
      1,
      "treefy: the review message is empty: write what the reviewer should know, as Markdown\n",
    ]);
    expect(message(store, "branch:wt/send")).toBeUndefined();
  });
});
