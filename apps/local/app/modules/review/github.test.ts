import { describe, expect, test } from "vitest";

import type { Note } from "../../types";
import { onGitHub, viewedTurns, wordsOf } from "./github";

// shared/prs.ts reads the project open from the store, which sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };

describe("your verdict on GitHub, for a PR's change (ADR-113)", () => {
  test("asked each time by default; always sends, unless Request changes has no words to send; never sends nothing; taking back sends nothing", () => {
    expect(onGitHub("ask", "approved", "")).toBe("ask");
    expect(onGitHub("ask", "changes", "Retry.")).toBe("ask");
    expect(onGitHub("always", "approved", "")).toBe("send");
    expect(onGitHub("always", "changes", "Retry.")).toBe("send");
    expect(onGitHub("always", "changes", " ")).toBe("ask");
    expect(onGitHub("never", "approved", "")).toBe("none");
    expect(onGitHub("ask", undefined, "")).toBe("none");
  });

  test("Request changes' words: the session's open notes on the change, must-fixes first, each a line of its own", () => {
    const n = (id: string, text: string, more: Partial<Note> = {}): Note => ({
      id,
      session: "s1",
      entry: "pr:7",
      at: {},
      text,
      created: `2026-12-14T10:0${id}:00Z`,
      ...more,
    });
    expect(
      wordsOf(
        [
          n("1", "Log the retry."),
          n("2", "Retry three times,\nnot twice.", { kind: "must-fix" }),
          n("3", "Done already.", { resolved: "2026-12-14T11:00:00Z" }),
          n("4", "Another change's.", { entry: "pr:8" }),
        ],
        "pr:7"
      )
    ).toBe("- Retry three times,\n  not twice.\n- Log the retry.");
    expect(wordsOf([], "pr:7")).toBe("");
  });

  test("the app's own asks to your agent, a pre-review, a tour, a setup, a PR body, code to explain, aren't Request changes' words", () => {
    const asks = [
      // Written by the app before its Flags left, and still in a session's file
      "Answer the open flags of this change in its PR body, or fix what they point at: one is still open. …, as the treefy skill's pull-request steps say: …",
      "This change has no flags. Open or update the PR for this change with the body treefy writes, as the treefy skill's pull-request steps say: …",
      "No node in any tree doc explains this code. For each file, point a tree doc's node at it, or add the node to the flow it belongs to, as the treefy skill says, …",
      "Have a fresh agent, one that didn't write this change, pre-review it as the treefy skill says: …",
      "Write a review tour for this change with `treefy tour --write <tour.md>`, as the treefy skill says: …",
      "Set treefy up in this repo, as the treefy skill's “Setting treefy up in a repo” says: …",
    ];
    expect(
      wordsOf(
        [
          ...asks.map((text, i): Note => ({
            id: `a${i}`,
            session: "s1",
            entry: "pr:7",
            at: {},
            text,
            created: `2026-12-14T09:0${i}:00Z`,
          })),
          {
            id: "n1",
            session: "s1",
            entry: "pr:7",
            at: {},
            text: "Retry three times, not twice.",
            created: "2026-12-14T10:00:00Z",
          },
        ],
        "pr:7"
      )
    ).toBe("- Retry three times, not twice.");
  });

  test("a file whose every change is checked turns Viewed; one unchecked turns back; nothing else is told", () => {
    expect(
      viewedTurns(new Set(["a.ts", "b.ts"]), new Set(["b.ts", "c.ts"]))
    ).toEqual([
      { path: "c.ts", viewed: true },
      { path: "a.ts", viewed: false },
    ]);
    expect(viewedTurns(new Set(["a.ts"]), new Set(["a.ts"]))).toEqual([]);
  });
});
